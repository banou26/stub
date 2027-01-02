// FIRST: ./dom installs the document @emotion/react reads at module scope.
import { mount, unmount, withIntl } from './dom'

import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { render } from 'preact'
import { act } from 'preact/test-utils'

// A mount receives its own connection. Later mounts can select a newer compatible
// release, but the first one keeps its player, commands and callbacks.
type Held = { version: string, protocol?: string }

type Payload = {
  initial: Record<string, unknown>
  onReady: () => void
  onStateChange: (state: number) => void
  onError: (code: number) => void
}
type Mount = {
  uri: string
  version: string
  iframe: HTMLIFrameElement
  protocol: string
  payload: Payload
  calls: [string, ...unknown[]][]
  unmounted: boolean
  attachedAtClose?: boolean
  signal?: AbortSignal
  /** FKN connected FTube's page: the mount answers */
  connect: () => Promise<void>
  /** FKN could not start it */
  refuse: (error: Error) => Promise<void>
  /** FTube's page started again, which ends this connection */
  close: () => Promise<void>
}

const fkn = vi.hoisted(() => ({
  held: new Map<string, Held>(),
  declines: false,
  refusal: '',
  mismatch: false,
  current: '0.0.87',
  notices: 0,
  hangs: false,
  installs: [] as [string, unknown][],
  mounts: [] as Mount[],
}))

vi.mock('@fkn/lib/packages', () => ({
  list: async () => [...fkn.held].map(([uri, record]) => ({ uri, ...record })),
  install: async (uri: string, options: { version?: string, protocol?: string }) => {
    fkn.installs.push([uri, options])
    if (fkn.hangs) return new Promise(() => {})
    if (fkn.refusal) throw Object.assign(new Error('Installation refused'), { code: fkn.refusal })
    if (fkn.declines) return null
    const record = { version: options.version ?? fkn.current, protocol: fkn.mismatch ? 'another@1' : options.protocol }
    if (!fkn.held.has(uri) || fkn.held.get(uri)?.protocol !== record.protocol) fkn.notices++
    fkn.held.set(uri, record)
    return { uri, ...record }
  },
  mount: (uri: string, { iframe, protocol, payload, signal }: { iframe: HTMLIFrameElement, protocol: string, payload: Payload, signal?: AbortSignal }) => {
    const held = fkn.held.get(uri)
    if (!held) return Promise.reject(Object.assign(new Error(`packages.mount: '${uri}' is not installed by this app`), { code: 'not-installed' }))
    let answer!: (mounted: unknown) => void
    let reject!: (error: Error) => void
    let closed!: () => void
    const entry: Mount = {
      uri, version: held.protocol ? fkn.current : held.version, iframe, protocol, payload, signal, calls: [], unmounted: false,
      connect: () => act(async () => { answer(mounted) }),
      refuse: error => act(async () => { reject(error) }),
      close: () => act(async () => { closed() }),
    }
    const remote = new Proxy({}, { get: (_, name: string) => async (...args: unknown[]) => { entry.calls.push([name, ...args]) } })
    const mounted = {
      remote,
      frame: iframe,
      closed: new Promise<void>(resolve => { closed = resolve }),
      unmount: () => { entry.attachedAtClose = iframe.isConnected; entry.unmounted = true; closed() },
    }
    fkn.mounts.push(entry)
    return new Promise((resolve, fail) => { answer = resolve; reject = fail })
  },
}))
vi.mock('../../../src/utils/fkn-sandbox', () => ({ inFknSandbox: () => true }))

const { default: YoutubeMinimalPlayer } = await import('../../../src/components/yt-minimal-player')

const FTUBE = 'npm:@banou/ftube'
const PROTOCOL = 'ftube-embed@1'
const INSTALL = [FTUBE, { noConfirm: true, protocol: PROTOCOL }]
const TRAILER = 'https://www.youtube.com/watch?v=phKPnPXm74c'
const OTHER = 'https://youtu.be/iiuRyNg3giw'

const hosts: HTMLElement[] = []

beforeEach(() => {
  vi.useFakeTimers()
  fkn.current = '0.0.87'
  fkn.held = new Map([[FTUBE, { version: fkn.current, protocol: PROTOCOL }]])
  fkn.refusal = ''
  fkn.mismatch = false
  fkn.notices = 0
  fkn.declines = false
  fkn.hangs = false
  fkn.installs = []
  fkn.mounts = []
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  while (hosts.length) unmount(hosts.pop()!)
  vi.restoreAllMocks()
  vi.useRealTimers()
})

type Props = Parameters<typeof YoutubeMinimalPlayer>[0]

// the library is loaded, and the install and the mount asked, over promises, which some turns of the queue settle
const settle = () => act(async () => { for (let turn = 0; turn < 50; turn++) await Promise.resolve() })

const player = async (props: Props) => {
  const host = mount(withIntl(<YoutubeMinimalPlayer {...props}/>))
  hosts.push(host)
  await settle()
  return {
    host,
    rerender: async (next: Props) => { act(() => { render(withIntl(<YoutubeMinimalPlayer {...next}/>), host) }); await settle() },
    frame: () => host.querySelector('iframe')!,
  }
}

const ready = (entry: Mount) => act(() => { entry.payload.onReady() })
const called = (entry: Mount) => entry.calls.map(([name]) => name)
const elapse = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })
// a page asks FKN what it holds once, and keeps the answer. FKN refusing a mount as not installed makes the next
// trailer ask again, which is how a test starts from a page that has not asked yet
const forget = async () => {
  const held = new Map(fkn.held)
  fkn.declines = true
  fkn.held.clear()
  const { host } = await player({ url: TRAILER, onError: () => {} })
  hosts.splice(hosts.indexOf(host), 1)
  act(() => { unmount(host) })
  fkn.held = held
  fkn.declines = false
  fkn.notices = 0
  fkn.installs = []
  fkn.mounts = []
}

test('a clean profile installs FTube by contract, retries a refusal and installs only once per page', async () => {
  fkn.held.clear()
  fkn.declines = true
  const onError = vi.fn()
  const { frame, rerender } = await player({ url: TRAILER, onError })
  expect(fkn.installs).toEqual([INSTALL])
  expect(onError, 'an FKN that does not install it is an error the parent hears').toHaveBeenCalledTimes(1)
  expect(fkn.mounts).toEqual([])
  expect(frame().style.visibility).toBe('hidden')

  fkn.declines = false
  await rerender({ url: OTHER, onError })
  expect(fkn.installs, 'the next trailer asks again').toEqual([INSTALL, INSTALL])
  expect(fkn.mounts.map(entry => entry.payload.initial.videoId)).toEqual(['iiuRyNg3giw'])

  await player({ url: TRAILER, onError })
  expect(fkn.installs, 'a later trailer shares the install').toHaveLength(2)
  expect(fkn.notices).toBe(1)
  expect(fkn.mounts.map(entry => entry.payload.initial.videoId)).toEqual(['iiuRyNg3giw', 'phKPnPXm74c'])
  expect(onError).toHaveBeenCalledTimes(1)
})

test('a previous pin becomes a protocol install, then new mounts update without replacing a running trailer', async () => {
  await forget()
  fkn.held.set(FTUBE, { version: '0.0.78' })
  const first = await player({ url: TRAILER })
  expect(fkn.installs).toEqual([INSTALL])
  const running = fkn.mounts[0]!
  await running.connect()
  ready(running)
  expect(running.version).toBe('0.0.87')
  fkn.current = '0.0.88'
  await player({ url: OTHER })
  expect(fkn.mounts[1]?.version).toBe('0.0.88')
  expect(running.version).toBe('0.0.87')
  expect(running.iframe).toBe(first.frame())
  expect(running.unmounted).toBe(false)
  expect(fkn.installs).toEqual([INSTALL])
  expect(fkn.notices).toBe(1)
  await forget()
  await player({ url: TRAILER })
  expect(fkn.notices).toBe(0)
})

test.each(['unavailable', 'invalid', 'mismatch'])('an incompatible or refused install (%s) cannot mount a different release', async failure => {
  await forget()
  fkn.held.set(FTUBE, { version: '0.0.78' })
  if (failure === 'mismatch') fkn.mismatch = true
  else fkn.refusal = failure
  const failed = vi.fn()
  await player({ url: TRAILER, onError: failed })
  expect(fkn.installs).toEqual([INSTALL])
  expect(failed).toHaveBeenCalledOnce()
  expect(fkn.mounts).toHaveLength(0)
})

test('an older FKN can keep using a known installed player but cannot install an unqualified latest', async () => {
  await forget()
  fkn.refusal = 'unsupported'
  fkn.held.clear()
  const failed = vi.fn()
  await player({ url: TRAILER, onError: failed })
  expect(failed).toHaveBeenCalledOnce()
  expect(fkn.mounts).toHaveLength(0)
  fkn.held.set(FTUBE, { version: '0.0.78' })
  await player({ url: OTHER, onError: failed })
  expect(failed).toHaveBeenCalledOnce()
  expect(fkn.mounts[0]?.version).toBe('0.0.78')
  expect(fkn.installs).toEqual([INSTALL, INSTALL])
})

test('inside fkn.app FTube is mounted as a package into a frame with no address of its own, and shown once it says it is ready', async () => {
  const { frame } = await player({ url: TRAILER, volume: 0, onError: () => {} })
  expect(fkn.mounts).toHaveLength(1)
  const [mounted] = fkn.mounts
  expect([mounted!.uri, mounted!.protocol, mounted!.iframe === frame()]).toEqual([FTUBE, 'ftube-embed@1', true])
  expect(mounted!.payload.initial).toEqual({
    videoId: 'phKPnPXm74c',
    playlist: ['phKPnPXm74c'],
    chromeless: true,
    fit: 'cover',
    preferHighQuality: true,
    autoplay: true,
    mute: true,
    loop: true,
    controls: false,
    disableKeyboard: true,
    ivLoadPolicy: 3,
    rel: 0,
    playsInline: true,
  })
  expect(frame().getAttribute('src'), 'no website is framed, which is what asked for "Any site"').toBeNull()
  expect(frame().getAttribute('allow')).toBe('autoplay; encrypted-media; picture-in-picture; cross-origin-isolated')
  expect(frame().hasAttribute('sandbox')).toBe(false)
  expect(frame().style.visibility, 'hidden while FTube starts').toBe('hidden')

  await mounted!.connect()
  expect(frame().style.visibility, 'connected, and not ready yet').toBe('hidden')
  ready(mounted!)
  expect(frame().style.visibility).toBe('')
  expect(called(mounted!), 'muted and playing, as the props say').toEqual(['mute', 'playVideo'])
})

test('an FTube that says it is ready before its connection is handed back is shown once both are held', async () => {
  const { frame } = await player({ url: TRAILER, volume: 0, onError: () => {} })
  ready(fkn.mounts[0]!)
  expect(frame().style.visibility).toBe('hidden')
  await fkn.mounts[0]!.connect()
  expect(frame().style.visibility).toBe('')
  expect(called(fkn.mounts[0]!)).toEqual(['mute', 'playVideo'])
})

test('the volume and the pause go as calls on the connection, the volume from 0 to 100', async () => {
  const { rerender } = await player({ url: TRAILER, volume: 0, onError: () => {} })
  const [mounted] = fkn.mounts
  await mounted!.connect()
  ready(mounted!)
  mounted!.calls.length = 0
  await rerender({ url: TRAILER, volume: 0.426, onError: () => {} })
  expect(mounted!.calls).toEqual([['unMute'], ['setVolume', 43]])
  mounted!.calls.length = 0
  await rerender({ url: TRAILER, volume: 0.426, paused: true, onError: () => {} })
  expect(mounted!.calls).toEqual([['pauseVideo']])
  expect(fkn.mounts, 'the same mount throughout').toHaveLength(1)
})

test('a new onError from the parent neither mounts again nor hides the trailer', async () => {
  const { frame, rerender } = await player({ url: TRAILER, onError: () => {} })
  await fkn.mounts[0]!.connect()
  ready(fkn.mounts[0]!)
  await rerender({ url: TRAILER, onError: () => {} })
  expect(fkn.mounts).toHaveLength(1)
  expect(frame().style.visibility).toBe('')
})

test('a video FTube cannot play is reported once and hidden, and its page is let go', async () => {
  const onError = vi.fn()
  const { frame } = await player({ url: TRAILER, onError })
  await fkn.mounts[0]!.connect()
  ready(fkn.mounts[0]!)
  act(() => { fkn.mounts[0]!.payload.onError(150) })
  expect(onError).toHaveBeenCalledTimes(1)
  expect(frame().style.visibility).toBe('hidden')
  expect(fkn.mounts[0]!.unmounted).toBe(true)
  // what it says after that is nothing to the page
  act(() => { fkn.mounts[0]!.payload.onError(150); fkn.mounts[0]!.payload.onReady() })
  await settle()
  expect(onError).toHaveBeenCalledTimes(1)
  expect(frame().style.visibility).toBe('hidden')
  expect(fkn.mounts, 'and no mount follows its page going').toHaveLength(1)
})

test('a reading banner shows the mounted player only once playback starts', async () => {
  const { frame } = await player({ url: TRAILER, waitForPlayback: true })
  const [mounted] = fkn.mounts
  await mounted!.connect()
  ready(mounted!)
  expect(frame().style.opacity).toBe('0')
  act(() => { mounted!.payload.onStateChange(1) })
  expect(frame().style.opacity).not.toBe('0')
})

test('a mounted one-shot preview ends without an automatic replay', async () => {
  const done = vi.fn()
  const { frame } = await player({ url: 'https://youtu.be/specTheme01', frameLabel: 'Example v1', onFinish: done })
  const mounted = fkn.mounts[0]!
  expect(mounted.payload.initial).toMatchObject({ loop: false, videoId: 'specTheme01' })
  expect(frame().getAttribute('title')).toBe('Example v1')
  await mounted.connect()
  ready(mounted)
  const before = called(mounted)
  act(() => mounted.payload.onStateChange(0))
  expect(done).toHaveBeenCalledOnce()
  expect(called(mounted)).toEqual(before)
})

test('a player that reports it ended is played again', async () => {
  await player({ url: TRAILER, onError: () => {} })
  const [mounted] = fkn.mounts
  await mounted!.connect()
  ready(mounted!)
  mounted!.calls.length = 0
  act(() => { mounted!.payload.onStateChange(1) })
  expect(mounted!.calls).toEqual([])
  act(() => { mounted!.payload.onStateChange(0) })
  expect(mounted!.calls).toEqual([['playVideo']])
})

test('another trailer lets the first one\'s page go and mounts into a new frame', async () => {
  const { frame, rerender } = await player({ url: TRAILER, onError: () => {} })
  const first = frame()
  await fkn.mounts[0]!.connect()
  ready(fkn.mounts[0]!)
  await rerender({ url: OTHER, onError: () => {} })
  expect(fkn.mounts[0]!.unmounted).toBe(true)
  expect(fkn.mounts[0]!.attachedAtClose).toBe(true)
  expect(fkn.mounts).toHaveLength(2)
  expect(frame(), 'a new element, so Back steps the app and not the trailer').not.toBe(first)
  expect(fkn.mounts[1]!.iframe).toBe(frame())
  expect(frame().style.visibility, 'hidden until the new one is ready').toBe('hidden')
  // the first one's callbacks are dead: a late word from it shows and reports nothing
  const onError = vi.fn()
  await rerender({ url: OTHER, onError })
  act(() => { fkn.mounts[0]!.payload.onReady(); fkn.mounts[0]!.payload.onError(150) })
  expect(frame().style.visibility).toBe('hidden')
  expect(onError).not.toHaveBeenCalled()
})

test('a trailer that leaves while FTube starts lets its page go once FKN hands it back', async () => {
  const { host } = await player({ url: TRAILER, onError: () => {} })
  const [mounted] = fkn.mounts
  hosts.splice(hosts.indexOf(host), 1)
  act(() => { unmount(host) })
  expect(mounted!.unmounted).toBe(false)
  expect(mounted!.signal?.aborted).toBe(true)
  await mounted!.connect()
  expect(mounted!.unmounted, 'or FKN would hold the page for good').toBe(true)
})

// a new address on a frame that already holds a page adds an entry to the tab's history, so Back would step the
// hidden trailer: a mount again takes a new frame, as another trailer does
test('an FTube whose page starts again is mounted once more in a new frame, as often as it played in between, and one that leaves again before it plays is an error', async () => {
  const onError = vi.fn()
  const { frame } = await player({ url: TRAILER, volume: 0, onError })
  const first = frame()
  await fkn.mounts[0]!.connect()
  ready(fkn.mounts[0]!)
  await fkn.mounts[0]!.close()
  await settle()
  expect(fkn.mounts).toHaveLength(2)
  expect(frame(), 'a new frame').not.toBe(first)
  expect(fkn.mounts[1]!.iframe).toBe(frame())
  expect(frame().style.visibility, 'its connection is dead').toBe('hidden')
  expect(onError).not.toHaveBeenCalled()
  await fkn.mounts[1]!.connect()
  ready(fkn.mounts[1]!)
  expect(frame().style.visibility).toBe('')
  expect(called(fkn.mounts[1]!), 'the commands are heard again').toEqual(['mute', 'playVideo'])

  // it played: a page that starts again hours later is no error
  await fkn.mounts[1]!.close()
  await settle()
  expect(fkn.mounts).toHaveLength(3)
  expect(onError).not.toHaveBeenCalled()

  // this one leaves before it plays
  await fkn.mounts[2]!.connect()
  await fkn.mounts[2]!.close()
  await settle()
  expect(fkn.mounts).toHaveLength(3)
  expect(onError).toHaveBeenCalledTimes(1)
  expect(frame().style.visibility).toBe('hidden')
})

test('an FKN that cannot start FTube is an error the parent hears', async () => {
  const onError = vi.fn()
  const { frame } = await player({ url: TRAILER, onError })
  await fkn.mounts[0]!.refuse(new Error('packages.mount: the package did not register a connection handler'))
  await settle()
  expect(onError).toHaveBeenCalledTimes(1)
  expect(frame().style.visibility).toBe('hidden')
})

test('FTube taken out of stub\'s packages while the page is open fails that trailer, and the next one installs it again', async () => {
  const onError = vi.fn()
  const { rerender } = await player({ url: TRAILER, onError })
  expect(fkn.mounts, 'the control: mounted').toHaveLength(1)
  fkn.held.clear()
  await rerender({ url: OTHER, onError })
  expect(onError).toHaveBeenCalledTimes(1)
  expect(fkn.installs).toEqual([])
  await rerender({ url: TRAILER, onError })
  expect(fkn.installs).toEqual([INSTALL])
  expect(fkn.mounts.map(entry => entry.payload.initial.videoId)).toEqual(['phKPnPXm74c', 'phKPnPXm74c'])
  expect(onError).toHaveBeenCalledTimes(1)
})

test('an FTube that connects and then says nothing is an error 20 s after it was asked for, its page let go, and one that said it is ready is left alone', async () => {
  const onError = vi.fn()
  await player({ url: TRAILER, onError })
  await fkn.mounts[0]!.connect()
  elapse(19_999)
  expect(onError).not.toHaveBeenCalled()
  elapse(1)
  expect(onError).toHaveBeenCalledTimes(1)
  expect(fkn.mounts[0]!.unmounted).toBe(true)

  const quiet = vi.fn()
  await player({ url: OTHER, onError: quiet })
  await fkn.mounts[1]!.connect()
  ready(fkn.mounts[1]!)
  elapse(60_000)
  expect(quiet).not.toHaveBeenCalled()
})

// FKN answers an install with no deadline: without a clock of the page's own, no trailer of the page would ever be
// reported, and the picture that stands in for a failed trailer would never show
test('an FKN that never answers is an error after 20 s too, and the next trailer asks it again', async () => {
  await forget()
  fkn.hangs = true
  const onError = vi.fn()
  const { rerender } = await player({ url: TRAILER, onError })
  elapse(20_000)
  expect(onError).toHaveBeenCalledTimes(1)
  expect(fkn.mounts).toEqual([])

  fkn.hangs = false
  await rerender({ url: OTHER, onError })
  expect(fkn.mounts.map(entry => entry.payload.initial.videoId)).toEqual(['iiuRyNg3giw'])
  expect(onError).toHaveBeenCalledTimes(1)
})

test('an FTube that starts after the 20 s is let go, and shows nothing', async () => {
  const onError = vi.fn()
  const { frame } = await player({ url: TRAILER, onError })
  elapse(20_000)
  expect(onError).toHaveBeenCalledTimes(1)
  await fkn.mounts[0]!.connect()
  ready(fkn.mounts[0]!)
  expect(fkn.mounts[0]!.unmounted).toBe(true)
  expect(frame().style.visibility).toBe('hidden')
  expect(onError).toHaveBeenCalledTimes(1)
})

test('a url that names no video mounts nothing and is reported', async () => {
  const onError = vi.fn()
  const { host } = await player({ url: 'https://example.com/trailer', onError })
  expect(host.querySelector('iframe')).toBeNull()
  expect(fkn.mounts).toEqual([])
  expect(onError).toHaveBeenCalledTimes(1)
})
