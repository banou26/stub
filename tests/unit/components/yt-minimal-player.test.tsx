// FIRST: ./dom installs the document @emotion/react reads at module scope.
import { mount, unmount, withIntl } from './dom'

import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { render } from 'preact'
import { act } from 'preact/test-utils'

import YoutubeMinimalPlayer from '../../../src/components/yt-minimal-player'

// The trailer player against a fake FTube embed. FakeEmbed models the stricter single-onReady
// behavior (`onReady` once, then `alreadyInitialized`, measured on anime.fkn.app 2026-10-09) so tests
// pin that `YoutubeMinimalPlayer` never restarts the handshake effect on parent re-renders.
//
// linkedom gives an iframe no `contentWindow`, and node has no global `addEventListener` or
// `location`, so the test supplies exactly those: a fake embed behind each frame, and the linkedom
// window as the page the embed posts to, which is what the global listener is in a browser.

const FTUBE = 'https://ftube.fkn.app'
const TRAILER = 'https://www.youtube.com/watch?v=phKPnPXm74c'
const OTHER = 'https://youtu.be/iiuRyNg3giw'

type Posted = { event: string, func?: string, args?: unknown[] }

/**
 * One per document a frame loads, so a new `src` on the same element is a new embed, as it is in a
 * browser. It stands in for both the frame's WindowProxy and the embed inside it.
 */
class FakeEmbed {
  readonly posted: Posted[] = []
  /** Whether the player's own script is running. Until it is, the embed answers nothing. */
  running = true
  /** Whether this player already answered a handshake. */
  initialized = false
  /** Set for an unavailable video, which reports this code as its own message right after its `onReady`. */
  error: number | null = null

  constructor (readonly src: string | null) {}

  postMessage (message: string, targetOrigin: string) {
    expect(targetOrigin).toBe(FTUBE)
    const data = JSON.parse(message) as Posted
    this.posted.push(data)
    if (data.event !== 'listening' || !this.running) return
    const answer = this.initialized ? 'alreadyInitialized' : 'onReady'
    const error = this.initialized ? null : this.error
    this.initialized = true
    // a posted message is delivered as a later task, never inside the sender's call
    setTimeout(() => this.send({ event: answer, info: null, channel: 'widget', id: 1 }), 0)
    if (error !== null) setTimeout(() => this.send({ event: 'onError', info: error, channel: 'widget', id: 1 }), 0)
  }

  send (payload: object) {
    window.dispatchEvent(Object.assign(new Event('message'), { origin: FTUBE, source: this, data: JSON.stringify(payload) }))
  }
}

const embeds = new WeakMap<object, FakeEmbed>()
const iframePrototype = Object.getPrototypeOf(document.createElement('iframe')) as object

const hosts: HTMLElement[] = []

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('location', { origin: 'https://anime.fkn.app' })
  vi.stubGlobal('addEventListener', window.addEventListener.bind(window))
  vi.stubGlobal('removeEventListener', window.removeEventListener.bind(window))
  Object.defineProperty(iframePrototype, 'contentWindow', {
    configurable: true,
    get (this: Element) {
      const src = this.getAttribute('src')
      let embed = embeds.get(this)
      if (embed?.src !== src) embeds.set(this, embed = new FakeEmbed(src))
      return embed
    },
  })
})

afterEach(() => {
  while (hosts.length) unmount(hosts.pop()!)
  delete (iframePrototype as { contentWindow?: unknown }).contentWindow
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

type Props = Parameters<typeof YoutubeMinimalPlayer>[0]

const player = (props: Props) => {
  const host = mount(withIntl(<YoutubeMinimalPlayer {...props}/>))
  hosts.push(host)
  return {
    host,
    rerender: (next: Props) => act(() => { render(withIntl(<YoutubeMinimalPlayer {...next}/>), host) }),
    frame: () => host.querySelector('iframe')!,
    embed: () => host.querySelector('iframe')!.contentWindow as unknown as FakeEmbed,
    /** The frame's `load`, which linkedom never fires on its own. */
    load: () => act(() => { host.querySelector('iframe')!.dispatchEvent(new Event('load')) }),
  }
}

const elapse = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })
const listening = (embed: FakeEmbed) => embed.posted.filter(message => message.event === 'listening').length
const commands = (embed: FakeEmbed) => embed.posted.filter(message => message.event === 'command').map(message => message.func)

test('a manually opened preview finishes once instead of looping like a trailer', () => {
  const done = vi.fn()
  const { frame, embed } = player({ url: 'https://youtu.be/specTheme01', frameLabel: 'Example v1', onFinish: done })
  elapse(300)
  expect(frame().title).toBe('Example v1')
  expect(new URL(frame().getAttribute('src')!).searchParams.get('loop')).toBe('0')
  const before = commands(embed())
  act(() => embed().send({ event: 'onStateChange', info: 0 }))
  expect(done).toHaveBeenCalledOnce()
  expect(commands(embed())).toEqual(before)
})

test('a reading banner keeps the artwork until playback, then keeps the frame through pause', () => {
  const { frame, embed, rerender } = player({ url: TRAILER, waitForPlayback: true })
  elapse(300)
  expect(commands(embed())).toContain('playVideo')
  expect(frame().style.opacity).toBe('0')
  act(() => embed().send({ event: 'infoDelivery', info: { playerState: 1 } }))
  expect(frame().style.opacity).not.toBe('0')
  act(() => embed().send({ event: 'onStateChange', info: 2 }))
  expect(frame().style.opacity).not.toBe('0')
  rerender({ url: OTHER, waitForPlayback: true })
  elapse(300)
  expect(frame().style.opacity).toBe('0')
  act(() => embed().send({ event: 'onStateChange', info: 1 }))
  expect(frame().style.opacity).not.toBe('0')
})

// CONTROL: the rig can see a frame go from hidden to shown, and the ready state drive the player.
test('shows the trailer once the embed answers the handshake with onReady', () => {
  const { frame, embed } = player({ url: TRAILER, volume: 0, onError: () => {} })
  const src = new URL(frame().getAttribute('src')!)
  expect(src.origin).toBe(FTUBE)
  expect(src.pathname).toBe('/embed/phKPnPXm74c')
  expect(Object.fromEntries(src.searchParams)).toEqual({
    enablejsapi: '1',
    ui: '0',
    fit: 'cover',
    preferHighQuality: '1',
    autoplay: '1',
    mute: '1',
    loop: '1',
    playlist: 'phKPnPXm74c',
    controls: '0',
    disablekb: '1',
    iv_load_policy: '3',
    rel: '0',
    playsinline: '1',
    origin: 'https://anime.fkn.app',
  })
  expect(src.searchParams.get('modestbranding')).toBeNull()
  expect(frame().style.visibility, 'hidden until the embed answers').toBe('hidden')

  elapse(300)
  expect(listening(embed())).toBe(1)
  expect(frame().style.visibility).toBe('')
  expect(commands(embed())).toEqual(['mute', 'playVideo'])
  expect(frame().getAttribute('title')).toBe('Trailer')
})

test.each(['https://www.youtube.com', 'https://youtube.fkn.app'])('ignores player events from %s', origin => {
  const onError = vi.fn()
  const { frame, embed } = player({ url: TRAILER, onError })
  const dispatch = (payload: object) => {
    window.dispatchEvent(Object.assign(new Event('message'), {
      origin,
      source: embed(),
      data: JSON.stringify(payload),
    }))
  }

  act(() => {
    dispatch({ event: 'onReady', info: null, channel: 'widget', id: 1 })
    dispatch({ event: 'onError', info: 150, channel: 'widget', id: 1 })
  })

  expect(frame().style.visibility).toBe('hidden')
  expect(onError).not.toHaveBeenCalled()
})

// Every parent's onError is keyed on live data, so a new one arrives after the embed is ready.
// Restarting the handshake for it hides the frame for good, since the embed answers only
// `alreadyInitialized` from then on: the trailer plays on while hidden, and the pause and
// volume controls are dead.
test('a parent handing a new onError after ready leaves the trailer showing and controllable', () => {
  const { frame, embed, rerender } = player({ url: TRAILER, volume: 0, onError: () => {} })
  elapse(300)
  expect(frame().style.visibility).toBe('')
  const asked = listening(embed())

  rerender({ url: TRAILER, volume: 0, onError: () => {} })
  expect(frame().style.visibility, 'still shown right after the re-render').toBe('')
  elapse(15_000)
  expect(frame().style.visibility, 'still shown once the timers ran').toBe('')
  expect(listening(embed()), 'the embed was not asked again').toBe(asked)

  rerender({ url: TRAILER, volume: 0, paused: true, onError: () => {} })
  expect(commands(embed()).at(-1)).toBe('pauseVideo')
})

test('asks until the embed answers, and stops once it has', () => {
  const { frame, embed } = player({ url: TRAILER, onError: () => {} })
  embed().running = false
  elapse(1_000)
  expect(listening(embed()), 'repeated while the player is not running yet').toBe(4)
  expect(frame().style.visibility).toBe('hidden')

  embed().running = true
  elapse(300)
  expect(frame().style.visibility).toBe('')
  elapse(15_000)
  expect(listening(embed())).toBe(5)
})

// A nonexistent id sometimes never answers at all, which would leave the theater showing a title over
// an empty frame and the modal without its cover. A throttled network put a WORKING embed's first
// answer at 12 s, before its `load` at 22 s (measured 2026-10-09), so silence only counts from `load`.
test('an embed still silent after its frame loaded is reported, however long the load took', () => {
  const onError = vi.fn()
  const { frame, embed, load } = player({ url: TRAILER, onError })
  embed().running = false
  elapse(30_000)
  expect(onError, 'not before the frame loaded').not.toHaveBeenCalled()

  load()
  elapse(9_000)
  expect(onError, 'not inside the budget').not.toHaveBeenCalled()
  elapse(2_000)
  expect(onError).toHaveBeenCalledTimes(1)
  expect(frame().style.visibility).toBe('hidden')

  const asked = listening(embed())
  elapse(15_000)
  expect(listening(embed()), 'stopped asking').toBe(asked)
  expect(onError).toHaveBeenCalledTimes(1)
})

// Effects run after paint, which a busy main thread or a hidden tab delays past the frame's `load`:
// a stubbed embed loaded about 25 ms after insertion.
test('a frame that loaded before the effects ran still starts the budget', () => {
  const onError = vi.fn()
  const host = document.body.appendChild(document.createElement('div'))
  hosts.push(host)
  act(() => {
    render(withIntl(<YoutubeMinimalPlayer url={TRAILER} onError={onError}/>), host)
    const frame = host.querySelector('iframe')!
    ;(frame.contentWindow as unknown as FakeEmbed).running = false
    frame.dispatchEvent(new Event('load'))
  })
  elapse(11_000)
  expect(onError).toHaveBeenCalledTimes(1)
})

test('a silent video replaced before its budget ran out never reports against the next one', () => {
  const latest = vi.fn()
  const { embed, load, rerender } = player({ url: TRAILER, onError: () => {} })
  embed().running = false
  load()
  elapse(5_000)

  rerender({ url: OTHER, onError: latest })
  embed().running = false
  elapse(15_000)
  expect(latest, 'the next frame has not loaded yet').not.toHaveBeenCalled()
})

test('a silent embed is reported to the latest onError', () => {
  const first = vi.fn()
  const latest = vi.fn()
  const { embed, load, rerender } = player({ url: TRAILER, onError: first })
  embed().running = false
  load()
  elapse(5_000)

  rerender({ url: TRAILER, onError: latest })
  elapse(6_000)
  expect(latest).toHaveBeenCalledTimes(1)
  expect(first).not.toHaveBeenCalled()
})

// Pins the ref: dropping onError from the effect's dependencies alone would call the first one
// forever, and the modal's first one spreads a stale list of dropped trailers.
test('an embed error reaches the latest onError', () => {
  const first = vi.fn()
  const latest = vi.fn()
  const { embed, rerender } = player({ url: TRAILER, onError: first })
  elapse(300)
  rerender({ url: TRAILER, onError: latest })

  act(() => { embed().send({ event: 'onError', info: 150, channel: 'widget', id: 1 }) })
  expect(latest).toHaveBeenCalledTimes(1)
  expect(first).not.toHaveBeenCalled()
})

// An unavailable video answers `onReady` and then `onError` 150 as two messages (measured on a live
// embed 2026-10-09). The theater keeps the errored url once every candidate is dropped, so the frame
// has to stay hidden through a new onError, and the answer it gave must not read as silence later.
test('an embed error hides the frame for good while the parent keeps the url', () => {
  const onError = vi.fn()
  const { frame, embed, rerender, load } = player({ url: TRAILER, onError })
  embed().error = 150
  elapse(300)
  expect(onError).toHaveBeenCalledTimes(1)
  expect(frame().style.visibility, 'hidden by the error').toBe('hidden')

  rerender({ url: TRAILER, onError: () => onError() })
  load()
  elapse(15_000)
  expect(frame().style.visibility, 'still hidden').toBe('hidden')
  expect(onError, 'reported once').toHaveBeenCalledTimes(1)
})

// What a parent does on an error: drop that trailer and pass the next one, which has to show.
test('an embed error belongs to its video: the next trailer still shows', () => {
  const { frame, embed, rerender } = player({ url: TRAILER, onError: () => {} })
  embed().error = 150
  elapse(300)
  expect(frame().style.visibility).toBe('hidden')

  rerender({ url: OTHER, onError: () => {} })
  elapse(300)
  expect(listening(embed())).toBe(1)
  expect(frame().style.visibility, 'the next trailer shows').toBe('')
})

// The modal opens over the theater, so two players share the page's `message` listeners.
test('another player on the page erroring leaves this one shown and unreported', () => {
  const mine = vi.fn()
  const theirs = vi.fn()
  const a = player({ url: TRAILER, onError: mine })
  const b = player({ url: OTHER, onError: theirs })
  elapse(300)
  expect(a.frame().style.visibility).toBe('')
  expect(b.frame().style.visibility).toBe('')

  act(() => { b.embed().send({ event: 'onError', info: 150, channel: 'widget', id: 1 }) })
  expect(b.frame().style.visibility, 'the erroring one is hidden').toBe('hidden')
  expect(theirs).toHaveBeenCalledTimes(1)
  expect(a.frame().style.visibility, 'this one stays shown').toBe('')
  expect(mine).not.toHaveBeenCalled()
})

test('a url that names no video is reported once per url, to the latest onError', () => {
  const first = vi.fn()
  const latest = vi.fn()
  const { host, rerender } = player({ url: 'https://example.com/trailer.mp4', onError: first })
  expect(host.querySelector('iframe')).toBeNull()
  expect(first).toHaveBeenCalledTimes(1)

  rerender({ url: 'https://example.com/trailer.mp4', onError: latest })
  expect(latest, 'the same url was already reported').not.toHaveBeenCalled()

  // what follows a drop when the next trailer cannot be addressed either
  rerender({ url: 'https://vimeo.com/1', onError: latest })
  expect(latest).toHaveBeenCalledTimes(1)
  expect(first).toHaveBeenCalledTimes(1)
})

// Changing `src` on a loaded frame pushes a session history entry, so Back would step the trailer
// rather than the app: measured on a live embed 2026-10-09, history.length went from 2 to 3 on a
// video change with one element, and stayed at 2 with a new element per video.
test('a new video gets a new frame, hidden until its own embed answers', () => {
  const { frame, embed, rerender } = player({ url: TRAILER, volume: 0, onError: () => {} })
  elapse(300)
  const before = frame()
  rerender({ url: TRAILER, volume: 0.42, onError: () => {} })
  expect(commands(embed()).slice(-2)).toEqual(['unMute', 'setVolume'])
  expect(embed().posted.at(-1)?.args).toEqual([42])

  rerender({ url: OTHER, volume: 0.42, onError: () => {} })
  expect(frame(), 'a new element, so no history entry').not.toBe(before)
  expect(frame().getAttribute('src')).toContain(`${FTUBE}/embed/iiuRyNg3giw?`)
  expect(frame().style.visibility).toBe('hidden')

  elapse(300)
  expect(listening(embed())).toBe(1)
  expect(frame().style.visibility).toBe('')
  expect(commands(embed()).slice(-3)).toEqual(['unMute', 'setVolume', 'playVideo'])
  expect(embed().posted.find(message => message.func === 'setVolume')?.args).toEqual([42])
})

test('the trailer frame stays out of keyboard tab order', () => {
  const { frame } = player({ url: TRAILER, onError: () => {} })
  expect(frame().getAttribute('tabIndex')).toBe('-1')
  expect(frame().hasAttribute('inert')).toBe(true)
})
