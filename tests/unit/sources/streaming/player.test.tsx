import { mount, unmount, withIntl } from '../../components/dom'

import type { MediaPlayerRemoteOptions } from '@banou/media-player'
import type { ComponentChildren } from 'preact'
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { makeRemoteVideo } from '../../components/remote-video'

const lib = vi.hoisted(() => ({
  createVideoElementHandle: vi.fn(), attachFrame: vi.fn(), resolve: vi.fn(), unavailable: vi.fn(), extension: false,
  controls: vi.fn(), release: vi.fn(), expose: vi.fn(), stop: vi.fn(),
  props: undefined as MediaPlayerRemoteOptions | undefined,
}))
vi.mock('@fkn/lib', () => ({
  attachFrame: lib.attachFrame, createVideoElementHandle: lib.createVideoElementHandle,
  isExtensionExposed: () => lib.extension,
}))
vi.mock('@banou/media-player/remote', () => ({ exposePlayer: lib.expose }))
vi.mock('@banou/media-player', () => ({
  MediaPlayer: (props: MediaPlayerRemoteOptions & { children: ComponentChildren }) => {
    lib.props = props
    return <div className="skin">{props.children}</div>
  },
}))
vi.mock('../../../../src/embed-unplayable', () => ({ tellUnplayable: lib.unavailable }))
vi.mock('../../../../src/sources/streaming/player-controls', () => ({ watchProviderVideo: lib.controls }))
vi.mock('../../../../src/sources/streaming/resolve', () => ({ resolveVideo: lib.resolve }))
const { default: Player } = await import('../../../../src/sources/streaming/player')

const nfb = 'https://www.nfb.ca/film/neighbours_voisins/embed/player/'
const uri = 'nfb:tt0044958.en.neighbours_voisins'
const edition = { url: nfb, title: 'Neighbours' }
const player = (sourceUri = uri, url = nfb, title?: string) => withIntl(
  <Player url={url} title={title} sourceUri={sourceUri} episodeUri={sourceUri} mediaUri="omdb:tt0044958"/>,
)
let host: HTMLElement
const goto = vi.fn()
const frame = { goto, evaluate: vi.fn(async () => undefined) }

beforeEach(() => {
  vi.clearAllMocks()
  Object.defineProperty(document, 'readyState', { configurable: true, get: () => 'complete' })
  lib.attachFrame.mockResolvedValue(frame)
  lib.resolve.mockResolvedValue(edition)
  lib.controls.mockReturnValue(lib.release)
  lib.expose.mockReturnValue(lib.stop)
  lib.extension = false
  lib.props = undefined
})
afterEach(() => { unmount(host) })

test.each([true, false])('the embedded player preserves the service until it can take control (extension %s)', async extension => {
  lib.extension = extension
  host = mount(player())
  await vi.waitFor(() => expect(lib.controls).toHaveBeenCalledOnce(), { timeout: 3000 })
  const iframe = host.querySelector('iframe')!
  expect(lib.resolve).toHaveBeenCalledWith('nfb', uri, nfb, undefined, expect.any(AbortSignal))
  expect(lib.attachFrame).toHaveBeenCalledWith(
    extension
      ? { iframe, domains: ['www.nfb.ca'], cookies: 'native', signIn: false }
      : { iframe, domains: ['www.nfb.ca'], cookies: 'persistent' },
  )
  if (!extension) expect('signIn' in lib.attachFrame.mock.calls[0]![0]).toBe(false)
  expect(goto).toHaveBeenCalledWith(nfb, { waitUntil: 'commit', timeout: 20_000 })
  expect(iframe.getAttribute('title')).toBe('Neighbours')
  expect(lib.props?.controls).toBe(false)
  expect(lib.expose).not.toHaveBeenCalled()
  const [attached, standalone, handOff] = lib.controls.mock.calls[0]!
  expect(attached).toBe(frame)
  expect(standalone).toBe(true)
  const { remote } = makeRemoteVideo()
  act(() => { handOff(remote) })
  expect(iframe.style.pointerEvents).toBe('none')
  expect(lib.props?.controls).toBe(true)
  expect(lib.props?.media?.duration).toBe(remote.duration)
  expect(lib.expose).toHaveBeenCalledOnce()
  act(() => { render(player(uri, nfb, 'Neighbours (1952)'), host) })
  expect(host.querySelector('iframe')).toBe(iframe)
  expect(lib.attachFrame).toHaveBeenCalledOnce()
  expect(lib.props?.title).toBe('Neighbours (1952)')
  act(() => { handOff(null) })
  expect(iframe.style.pointerEvents).not.toBe('none')
  expect(lib.props?.controls).toBe(false)
  expect(lib.stop).toHaveBeenCalledOnce()
  act(() => { render(null, host) })
  expect(lib.release).toHaveBeenCalledOnce()
})

test('free regional services skip native sign-in on the extension while account services keep it', async () => {
  lib.extension = true
  const tubiUrl = 'https://tubitv.com/movies/12345'
  lib.resolve.mockResolvedValueOnce({ url: tubiUrl, title: 'Free film' })
  host = mount(player('tubi:tt0044958', tubiUrl))
  await vi.waitFor(() => expect(lib.controls).toHaveBeenCalledOnce(), { timeout: 3000 })
  expect(lib.attachFrame).toHaveBeenCalledWith({
    iframe: host.querySelector('iframe')!,
    domains: ['tubitv.com'],
    cookies: 'native',
    signIn: false,
  })
  unmount(host)

  vi.clearAllMocks()
  lib.extension = true
  lib.attachFrame.mockResolvedValue(frame)
  lib.controls.mockReturnValue(lib.release)
  lib.expose.mockReturnValue(lib.stop)
  const hooplaUrl = 'https://www.hoopladigital.com/title/12345'
  lib.resolve.mockResolvedValueOnce({ url: hooplaUrl, title: 'Library film' })
  host = mount(player('hoopla:tt0044958', hooplaUrl))
  await vi.waitFor(() => expect(lib.controls).toHaveBeenCalledOnce(), { timeout: 3000 })
  expect(lib.attachFrame).toHaveBeenCalledWith({
    iframe: host.querySelector('iframe')!,
    domains: ['www.hoopladigital.com'],
    cookies: 'native',
  })
  expect('signIn' in lib.attachFrame.mock.calls[0]![0]).toBe(false)
})

test.each([undefined, 'https://outside.example/film', 'http://www.nfb.ca/film/1', 'https://u@www.nfb.ca/film/1'])(
  'no new frame for an unavailable or mismatched edition (%s)', async url => {
    lib.resolve.mockResolvedValueOnce(url && { url, title: 'Other' })
    host = mount(player())
    await vi.waitFor(() => expect(lib.unavailable).toHaveBeenCalledOnce())
    expect(host.textContent).toContain('Failed to load player')
    expect(host.querySelector('iframe')).toBeNull()
    expect(lib.attachFrame).not.toHaveBeenCalled()
  },
)

test('a late edition cannot replace the next player or report that it failed', async () => {
  const pending = Promise.withResolvers<typeof edition>()
  lib.resolve.mockReturnValueOnce(pending.promise)
  lib.extension = true
  host = mount(player())
  await vi.waitFor(() => expect(lib.resolve).toHaveBeenCalledOnce())
  const next = { url: 'https://www.onf.ca/film/voisins-neighbours/embed/player/', title: 'Voisins' }
  lib.resolve.mockResolvedValueOnce(next)
  act(() => { render(player('nfb:tt0044958.fr.voisins-neighbours', next.url), host) })
  await vi.waitFor(() => expect(lib.attachFrame).toHaveBeenCalledOnce())
  expect(lib.resolve.mock.calls[0]![4]?.aborted).toBe(true)
  await act(async () => { pending.resolve(edition) })
  expect(goto).toHaveBeenCalledOnce()
  expect(goto.mock.calls[0]![0]).toBe(next.url)
  expect(lib.unavailable).not.toHaveBeenCalled()
})

test('a late frame attachment cannot start a provider after teardown', async () => {
  const pending = Promise.withResolvers<typeof frame>()
  lib.extension = true
  lib.attachFrame.mockReturnValueOnce(pending.promise)
  host = mount(player())
  await vi.waitFor(() => expect(lib.attachFrame).toHaveBeenCalledOnce())
  act(() => { render(null, host) })
  await act(async () => { pending.resolve(frame) })
  expect(goto).not.toHaveBeenCalled()
  expect(lib.controls).not.toHaveBeenCalled()
})

test('no film reaches the screen without the matching credit link', async () => {
  const url = 'https://commons.wikimedia.org/wiki/File:Example.webm'
  lib.resolve.mockResolvedValueOnce({ title: 'Example', url: 'https://upload.wikimedia.org/Example.webm', attribution: 'Studio' })
  host = mount(player('wikicommons:tt1254207.40108642', url))
  await vi.waitFor(() => expect(lib.unavailable).toHaveBeenCalledOnce())
  expect(host.querySelector('iframe, video')).toBeNull()
})

test.each(['NotAllowedError', 'AbortError'])('a blocked or interrupted autoplay keeps the film controls (%s)', async reason => {
  const url = 'https://commons.wikimedia.org/wiki/File:Example.webm'
  const file = 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Example.webm'
  lib.resolve.mockResolvedValueOnce({ title: 'Example', url: file, attribution: 'Studio', creditUrl: url })
  const { remote } = makeRemoteVideo()
  lib.createVideoElementHandle.mockReturnValue(remote)
  const proto = Object.getPrototypeOf(document.createElement('video'))
  const play = vi.fn(async () => { throw new DOMException('Playback interrupted', reason) })
  const pause = vi.fn()
  const load = vi.fn()
  Object.assign(proto, { canPlayType: () => 'probably', play, pause, load })
  try {
    host = mount(player('wikicommons:tt1254207.40108642', url))
    await vi.waitFor(() => expect(host.querySelector('video')?.src).toBe(file))
    const element = host.querySelector('video')!
    expect(lib.expose).not.toHaveBeenCalled()
    await act(async () => { element.dispatchEvent(new Event('loadeddata')) })
    expect(lib.createVideoElementHandle).toHaveBeenCalledWith(element)
    expect(play).toHaveBeenCalledOnce()
    expect(lib.unavailable).not.toHaveBeenCalled()
    expect(lib.props?.controls).toBe(true)
    expect(lib.expose).toHaveBeenCalledOnce()
    act(() => { render(null, host) })
    expect(lib.stop).toHaveBeenCalledOnce()
    expect(pause).toHaveBeenCalledOnce()
    expect(load).toHaveBeenCalledOnce()
  } finally {
    act(() => { render(null, host) })
    for (const key of ['canPlayType', 'play', 'pause', 'load']) delete proto[key]
  }
})
