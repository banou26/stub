// FIRST, and it has to stay first: ../../components/dom installs the document that @emotion/react
// reads at module scope. See the file for what happens when it does not.
import { button, mount, unmount, withIntl } from '../../components/dom'

import type { DelegatedTracks } from '@banou/media-player'
import type { Frame, GotoOptions } from '@fkn/lib'
import type { EmbedTracks, TrackKind } from '../../../../src/embed-tracks'
import type { CrunchyrollTracks } from '../../../../src/sources/crunchyroll/cr-native-controls'
import type { ComponentChildren } from 'preact'
import type { WindowSignIn } from '../../../../src/sources/login-window'
import type { TrackLanguages } from '../../../../src/utils/track-languages'

import { render as renderInto } from 'preact'
import { act } from 'preact/test-utils'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test'

import { CONNECTED_CHANNEL } from '../../../../src/tracking/connections'
import { ALWAYS_SUBTITLES_KEY, AUDIO_LANGUAGE_KEY, readTrackLanguages, SUBTITLE_LANGUAGE_KEY } from '../../../../src/utils/track-languages'
import { fakeBroadcastChannel } from '../../tracking/broadcast-channel'

// The sign-in wiring of the Crunchyroll player, rendered for real against a fake frame. Crunchyroll
// itself is out of reach here: what is pinned is which sign-in each backend opens, that the cloud
// window is opened INSIDE the click, and what each outcome of that window does to the player.

const lib = vi.hoisted(() => ({ extension: false, operations: [] as string[], attachFrame: vi.fn() }))
vi.mock('@fkn/lib', async importOriginal => ({
  ...await importOriginal<typeof import('@fkn/lib')>(),
  attachFrame: lib.attachFrame,
  isExtensionExposed: () => lib.extension,
  readExtensionHandshake: () => ({ status: 'ok', abi: 10, operations: lib.operations }),
}))

const signIn = vi.hoisted(() => vi.fn())
vi.mock('../../../../src/sources/login-window', () => ({ signInThroughWindow: signIn }))

// the skip events are a separate concern, and stay unanswered here
vi.mock('../../../../src/utils/fetch', () => ({ fetch: () => new Promise(() => {}) }))

// the media player skin needs a real media to draw anything, and none of it is under test here
// beyond the audio tracks and qualities its menu is handed
// and whether it serves the watch page the player of the episode's video
const skin = vi.hoisted(() => ({ audioTracks: undefined as DelegatedTracks | undefined, quality: undefined as DelegatedTracks | undefined, remote: null as unknown, expose: true }))
vi.mock('../../../../src/sources/crunchyroll/cr-videojs-player', () => ({
  default: ({ children, audioTracks, quality, remote, expose = true }: { children?: ComponentChildren, audioTracks?: DelegatedTracks, quality?: DelegatedTracks, remote: unknown, expose?: boolean }) => {
    skin.audioTracks = audioTracks
    skin.quality = quality
    skin.remote = remote
    skin.expose = expose
    return <div className="skin">{children}</div>
  },
}))

// a reason the viewer can fix is shown in the player, and the watch page is not told it cannot play
const unplayable = vi.hoisted(() => vi.fn())
vi.mock('../../../../src/embed-unplayable', () => ({ tellUnplayable: unplayable }))

// the channel to the watch page, captured: what the player serves and the pick it hands over
const served = vi.hoisted(() => vi.fn((..._args: unknown[]) => () => {}))
vi.mock('../../../../src/embed-tracks', () => ({ serveEmbedTracks: served }))

const controls = vi.hoisted(() => ({ discover: vi.fn(), select: vi.fn() }))
vi.mock('../../../../src/sources/crunchyroll/cr-native-controls', async importOriginal => ({
  ...await importOriginal<typeof import('../../../../src/sources/crunchyroll/cr-native-controls')>(),
  discoverCrunchyrollTracks: controls.discover,
  selectCrunchyrollTrack: controls.select,
}))

// the player's channel is made as it loads
const Channel = fakeBroadcastChannel()
vi.stubGlobal('BroadcastChannel', Channel)
const { default: CrunchyrollPlayer } = await import('../../../../src/sources/crunchyroll/player')
const { startLanguage } = await import('../../../../src/i18n')
const { siteStatuses } = await import('../../../../src/tracking/site-status')

const EPISODE = 'https://www.crunchyroll.com/watch/GXXXXXXXX/an-episode'
const SIGNED_OUT_NOTE = 'Sign in to Crunchyroll to watch.'

// a watch page that settles as signed out: each load shows the client's `.shell-header` on the first
// read, then the anonymous user menu alone (see login-state.test.ts for the traced timelines)
const makeFrame = () => {
  let shells = 0
  const frame = {
    goto: vi.fn(async (_url: string, _options?: GotoOptions) => {}),
    addStyleTag: vi.fn(async () => {}),
    locator: (selector: string) => ({
      exists: async () => {
        if (selector !== '.shell-header') return selector === '#user-menu-anonymous'
        if (shells === frame.goto.mock.calls.length) return false
        shells = frame.goto.mock.calls.length
        return true
      },
    }),
  }
  return frame
}

const hosts: HTMLElement[] = []

const render = async (languages?: TrackLanguages, tracker?: Parameters<typeof CrunchyrollPlayer>[0]['tracker']) => {
  const host = mount(withIntl(<CrunchyrollPlayer url={EPISODE} mediaUri="" episodeUri="" sourceUri="" languages={languages} tracker={tracker} />))
  hosts.push(host)
  return host
}

// the player picks a backend only once the page has loaded, then gives a late extension 300 ms
const signedOut = async (host: HTMLElement, label: string) => {
  await vi.waitFor(() => expect(button(host, label)).toBeTruthy(), { timeout: 5_000 })
  expect(host.textContent).toContain(SIGNED_OUT_NOTE)
  return button(host, label)!
}

let frame: ReturnType<typeof makeFrame>
let open: ReturnType<typeof vi.fn>
const stored = new Map<string, string>()
// the trackers connected in this browser, which the app's page reads (tracking/connections.ts)
const connected = () => JSON.parse(stored.get('stub.sessions') ?? '[]')
// and what it hears of a sign in here with Crunchyroll connected already (tracking/site-sessions.ts)
const told: unknown[] = []
new Channel(CONNECTED_CHANNEL).onmessage = ({ data }) => { told.push(data) }

beforeEach(() => {
  Object.defineProperty(document, 'readyState', { configurable: true, get: () => 'complete' })
  frame = makeFrame()
  lib.extension = false
  lib.operations = []
  lib.attachFrame.mockReset().mockResolvedValue(frame)
  signIn.mockReset().mockReturnValue(new Promise(() => {}))
  unplayable.mockReset()
  // the extension's plain popup, which a cloud sign-in must never reach for
  open = vi.fn(() => ({ closed: false }))
  vi.stubGlobal('open', open)
  stored.clear()
  told.length = 0
  vi.stubGlobal('localStorage', { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => { stored.set(key, value) } })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  while (hosts.length) unmount(hosts.pop()!)
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

// the declarations emotion inserted for one of the player's classes
const ruleOf = (className: string) => [...document.head.querySelectorAll('style')]
  .map(style => style.textContent)
  .join('')
  .match(new RegExp(`\\.${className}\\{([^}]*)\\}`))?.[1] ?? ''

describe('while the episode loads', () => {
  test('the player\'s spinner sits on the black cover over the frame, with no text', async () => {
    const held = Promise.withResolvers<void>()
    frame.goto.mockImplementation(() => held.promise)
    const host = await render()
    await vi.waitFor(() => expect(frame.goto).toHaveBeenCalled(), { timeout: 5_000 })

    const overlay = host.querySelector('.overlay')!
    expect(overlay.querySelector('.loading-spinner[role="status"]')?.getAttribute('aria-label')).toBe('Loading')
    expect(overlay.textContent).toBe('')
    expect(host.textContent).not.toContain('Loading Crunchyroll player')
    // Crunchyroll keeps loading in the frame, under a cover that is opaque and above it
    expect(host.querySelector('.skin iframe.cr-frame')).toBeTruthy()
    expect(ruleOf('overlay')).toMatch(/inset:0;/)
    expect(ruleOf('overlay')).toMatch(/background:#000;/)
    expect(ruleOf('overlay')).toMatch(/z-index:30;/)
    held.resolve()
  })

  test('in German, the sign-in line and its button read German', async () => {
    try {
      await startLanguage({ language: 'de', languages: ['de-DE'] })
      const host = await render()
      await vi.waitFor(() => expect(button(host, 'Bei Crunchyroll anmelden')).toBeTruthy(), { timeout: 5_000 })
      expect(host.querySelector('.overlay')?.textContent).toBe('Melde dich bei Crunchyroll an, um zu schauen.Bei Crunchyroll anmelden')
    } finally {
      await startLanguage({ language: 'en', languages: ['en-US'] })
    }
  })

  test('a page that settles signed out swaps the spinner for the sign-in, and keeps Play on it', async () => {
    const host = await render()
    await signedOut(host, 'Sign in to Crunchyroll')
    expect(host.querySelector('.loading-spinner')).toBeNull()
    expect(unplayable).not.toHaveBeenCalled()
  })
})

describe('cloud backend', () => {
  test('an unresolved account shows Loading without opening a local or synced website', async () => {
    lib.extension = true
    const host = await render(undefined, null)
    await act(async () => { await Promise.resolve() })
    expect(host.querySelector('.loading-spinner')).toBeTruthy()
    expect(host.querySelector('iframe')).toBeNull()
    expect(lib.attachFrame).not.toHaveBeenCalled()
  })

  test.each([false, true])('a new player login can follow the FKN account with native window support %s', async native => {
    lib.extension = true
    lib.operations = native ? ['attachWindow'] : []
    const save = vi.fn(async () => true)
    signIn.mockResolvedValue('authed')
    const host = await render(undefined, { linked: false, begin: () => ({ signal: new AbortController().signal, save }) })
    await vi.waitFor(() => expect(host.textContent).toContain(SIGNED_OUT_NOTE))
    // First try playback with the existing browser connection.
    expect(lib.attachFrame).toHaveBeenCalledWith(expect.objectContaining({ cookies: 'native' }))
    button(host, 'Sign in to Crunchyroll')!.click()
    expect(signIn).toHaveBeenCalledWith(expect.objectContaining({ cookies: 'synced' }))
    await vi.waitFor(() => expect(save).toHaveBeenCalledOnce())
    expect(open).not.toHaveBeenCalled()
    expect(connected()).toEqual([])
  })

  test('a linked tracker and its player use the same account sign-in without creating a device connection', async () => {
    const scope = new AbortController()
    const save = vi.fn(async () => true)
    const tracker = { linked: true, begin: () => ({ signal: scope.signal, save }) }
    signIn.mockResolvedValue('authed')
    const host = await render(undefined, tracker)
    const press = await signedOut(host, 'Sign in to Crunchyroll')
    expect(lib.attachFrame).toHaveBeenCalledWith(expect.objectContaining({ cookies: 'synced' }))
    press.click()
    expect(signIn).toHaveBeenCalledWith(expect.objectContaining({ cookies: 'synced' }))
    await vi.waitFor(() => expect(save).toHaveBeenCalledOnce())
    expect(connected()).toEqual([])
    expect(told).toEqual(['cr'])
  })

  test('a different account cannot inherit the result of a pending player sign-in', async () => {
    const scope = new AbortController()
    const save = vi.fn(async () => true)
    const outcome = Promise.withResolvers<WindowSignIn>()
    signIn.mockReturnValue(outcome.promise)
    const host = await render(undefined, { linked: true, begin: () => ({ signal: scope.signal, save }) })
    ;(await signedOut(host, 'Sign in to Crunchyroll')).click()
    scope.abort()
    outcome.resolve('authed')
    await outcome.promise
    expect(save).not.toHaveBeenCalled()
    expect(connected()).toEqual([])
    expect(told).toEqual([])
  })

  // every control runs as page code (see cr-page.ts), so Interaction and Site data are never asked
  test('the attach asks upfront for Evaluation alone, for tracks, quality, seeking and thumbnails', async () => {
    await render()
    await vi.waitFor(() => expect(lib.attachFrame).toHaveBeenCalled())
    const [options] = lib.attachFrame.mock.calls[0]!
    const { permissions } = options as { permissions: { category: string, reason: string }[] }
    expect(permissions.map(({ category }) => category)).toEqual(['evaluation'])
    expect(permissions[0]!.reason).toMatch(/audio, subtitles and quality.*seek.*thumbnails/)
    // @fkn/lib refuses a reason over 100 characters, and that refusal fails the attach itself
    expect(permissions[0]!.reason.length).toBeLessThanOrEqual(100)
  })

  // since @fkn/lib 0.9.42 the jar picks the backend, so the cloud layout asks for the cloud's jar
  test('attaches on the cloud jar, the one its sign-in window signs in to', async () => {
    await render()
    await vi.waitFor(() => expect(lib.attachFrame).toHaveBeenCalled())
    expect(lib.attachFrame).toHaveBeenCalledWith(expect.objectContaining({ cookies: 'persistent' }))
  })

  test('the sign-in button opens the window inside the click, on the SSO page and its hosts', async () => {
    const host = await render()
    const signInButton = await signedOut(host, 'Sign in to Crunchyroll')

    signInButton.click()
    // counted before anything is awaited: the window only opens with the click's own activation
    expect(signIn).toHaveBeenCalledTimes(1)

    const [{ url, domains, isSignedIn }] = signIn.mock.calls[0]!
    expect(new URL(url).origin + new URL(url).pathname).toBe('https://sso.crunchyroll.com/authorize')
    expect(new URL(url).searchParams.get('state')).toBe('/')
    expect(domains).toContain('sso.crunchyroll.com')
    expect(domains).toContain('www.crunchyroll.com')

    // the signed-in marker, read with a severity-0 exists() so the poll never prompts
    const read = vi.fn(async (_selector: string) => true)
    await isSignedIn({ locator: (selector: string) => ({ exists: () => read(selector) }) } as unknown as Frame)
    expect(read).toHaveBeenCalledWith('#user-menu-authenticated')

    // and the in-frame sign-in is gone: the player frame is only ever sent to the episode
    expect(frame.goto.mock.calls.map(([target]) => target)).toEqual([EPISODE])
    await vi.waitFor(() => expect(button(host, 'Finish signing in the window...')?.disabled).toBe(true))
  })

  // the window is already closed by then, so the whole iframe reloads on a fresh attach
  test('a page whose load never finishes still reaches the sign-in prompt', async () => {
    // a signed-out page's consent script can hold its load past any deadline; only the page's markers may decide
    frame.goto.mockImplementation(async (_url: string, options?: GotoOptions) => {
      if (options?.waitUntil === 'load') await new Promise(() => {})
    })
    const host = await render()
    await signedOut(host, 'Sign in to Crunchyroll')
  })

  test('a signed-in window remounts the player iframe, which loads the episode again', async () => {
    signIn.mockResolvedValue('authed' satisfies WindowSignIn)
    const host = await render()
    ;(await signedOut(host, 'Sign in to Crunchyroll')).click()

    await vi.waitFor(() => expect(lib.attachFrame).toHaveBeenCalledTimes(2))
    const [first, second] = lib.attachFrame.mock.calls.map(([options]) => (options as { iframe: HTMLIFrameElement }).iframe)
    expect(second).not.toBe(first)
    expect(first!.isConnected).toBe(false)
    expect(host.querySelector('iframe')).toBe(second)
    await vi.waitFor(() => expect(frame.goto).toHaveBeenCalledTimes(2))
    expect(frame.goto).toHaveBeenLastCalledWith(EPISODE, { waitUntil: 'commit' })
  })

  test('a confirmed sign-in turns Crunchyroll tracking on in this browser', async () => {
    const ended = Promise.withResolvers<WindowSignIn>()
    signIn.mockReturnValue(ended.promise)
    const host = await render()
    ;(await signedOut(host, 'Sign in to Crunchyroll')).click()
    expect(connected(), 'not while the window is open').toEqual([])
    ended.resolve('authed')
    await vi.waitFor(() => expect(connected()).toEqual(['cr']))
  })

  test('a window the browser blocked turns nothing on', async () => {
    signIn.mockResolvedValue('blocked' satisfies WindowSignIn)
    const host = await render()
    ;(await signedOut(host, 'Sign in to Crunchyroll')).click()
    await vi.waitFor(() => expect(host.textContent).toContain('The login popup was blocked'))
    expect(connected()).toEqual([])
  })

  test('a window closed without signing in comes back to the sign-in button', async () => {
    signIn.mockResolvedValue('closed' satisfies WindowSignIn)
    const host = await render()
    ;(await signedOut(host, 'Sign in to Crunchyroll')).click()

    await vi.waitFor(() => expect(frame.goto).toHaveBeenCalledTimes(2))
    const again = await signedOut(host, 'Sign in to Crunchyroll')
    expect(again.disabled).toBe(false)
    expect(connected()).toEqual([])
    expect(lib.attachFrame).toHaveBeenCalledTimes(1)
  })

  test('a blocked window shows the blocked notice, whose button opens the window again', async () => {
    signIn.mockResolvedValue('blocked' satisfies WindowSignIn)
    const host = await render()
    ;(await signedOut(host, 'Sign in to Crunchyroll')).click()

    await vi.waitFor(() => expect(host.textContent).toContain('The login popup was blocked'))
    button(host, 'Open Crunchyroll Login Page')!.click()
    expect(signIn).toHaveBeenCalledTimes(2)
    expect(open).not.toHaveBeenCalled()
    expect(frame.goto).toHaveBeenCalledTimes(1)
  })

  test('a refused window mode surfaces an error with Retry', async () => {
    signIn.mockResolvedValue('unsupported' satisfies WindowSignIn)
    const host = await render()
    ;(await signedOut(host, 'Sign in to Crunchyroll')).click()

    await vi.waitFor(() => expect(host.textContent).toContain('The Crunchyroll sign-in window could not be opened here.'))
    expect(connected()).toEqual([])
    expect(button(host, 'Retry')).toBeTruthy()
  })
})

describe('extension backend', () => {
  test.each(['attachWindow', 'openWindow'])('%s follows the login through FKN, including a blocked retry and a cancellation', async operation => {
    lib.extension = true
    lib.operations = [operation]
    signIn.mockResolvedValueOnce('blocked').mockResolvedValueOnce('closed').mockResolvedValueOnce('authed')
    const host = await render()
    await vi.waitFor(() => expect(host.textContent).toContain(SIGNED_OUT_NOTE))
    button(host, 'Sign in to Crunchyroll')!.click()
    expect(signIn).toHaveBeenCalledOnce()
    await vi.waitFor(() => expect(host.textContent).toContain('The login popup was blocked'))
    button(host, 'Open Crunchyroll Login Page')!.click()
    expect(signIn).toHaveBeenCalledTimes(2)
    await vi.waitFor(() => expect(frame.goto).toHaveBeenCalledTimes(2))
    expect(connected()).toEqual([])
    ;(await signedOut(host, 'Sign in to Crunchyroll')).click()
    await vi.waitFor(() => expect(connected()).toEqual(['cr']))
    expect(open).not.toHaveBeenCalled()
  })

  test("attaches on the browser's own cookies, which only the extension serves, and sends the episode at commit", async () => {
    lib.extension = true
    await render()
    await vi.waitFor(() => expect(frame.goto).toHaveBeenCalled())
    expect(lib.attachFrame).toHaveBeenCalledWith(expect.objectContaining({ cookies: 'native' }))
    expect(frame.goto).toHaveBeenCalledWith(EPISODE, { waitUntil: 'commit' })
  })

  // the extension refuses window mode, and its frame reads the real browser session anyway
  test('keeps the plain popup on the real site, and never opens an FKN window', async () => {
    lib.extension = true
    const host = await render()
    ;(await signedOut(host, 'Open Crunchyroll Login Page')).click()

    expect(open).toHaveBeenCalledTimes(1)
    expect(open.mock.calls[0]).toEqual([expect.stringContaining('https://sso.crunchyroll.com/authorize?'), '_blank', 'width=500,height=700'])
    expect(signIn).not.toHaveBeenCalled()
  })

  test("closing the sign-in popup turns Crunchyroll's tracking on in this browser, as Log in on its chip does", async () => {
    lib.extension = true
    const popup = { closed: false }
    open.mockReturnValue(popup)
    const host = await render()
    ;(await signedOut(host, 'Open Crunchyroll Login Page')).click()
    expect(connected(), 'not while the popup is open').toEqual([])

    popup.closed = true
    await vi.waitFor(() => expect(connected()).toEqual(['cr']), { timeout: 2_000 })
  })

  // stub offers no Crunchyroll sign out with the extension, so every sign in after the first is one of these
  test("closing the sign-in popup with Crunchyroll's tracking already on still tells the app's page", async () => {
    lib.extension = true
    stored.set('stub.sessions', JSON.stringify(['cr']))
    const popup = { closed: false }
    open.mockReturnValue(popup)
    const host = await render()
    ;(await signedOut(host, 'Open Crunchyroll Login Page')).click()

    popup.closed = true
    await vi.waitFor(() => expect(told).toEqual(['cr']), { timeout: 2_000 })
    expect(connected()).toEqual(['cr'])
  })

  test('a popup the browser blocked turns nothing on', async () => {
    lib.extension = true
    open.mockReturnValue(null)
    const host = await render()
    ;(await signedOut(host, 'Open Crunchyroll Login Page')).click()
    await vi.waitFor(() => expect(host.textContent).toContain('The login popup was blocked'))
    expect(connected()).toEqual([])
  })
})

// what Accounts shows for Crunchyroll comes from here at no cost: the player's own check of the page
describe('the sign-in state the page settles on', () => {
  const record = vi.fn<typeof siteStatuses.record>()
  const recorded = () => record.mock.calls.filter(([site]) => site === 'crunchyroll').map(([, state]) => state)

  beforeEach(() => { vi.spyOn(siteStatuses, 'record').mockImplementation(record.mockReset()) })

  for (const [backend, signInLabel] of [['cloud', 'Sign in to Crunchyroll'], ['extension', 'Open Crunchyroll Login Page']] as const) {
    test(`on the ${backend}, a signed-out page is remembered as signed out`, async () => {
      lib.extension = backend === 'extension'
      await signedOut(await render(), signInLabel)
      expect(recorded()).toEqual(['signed-out'])
    })

    test(`on the ${backend}, a signed-in page is remembered as signed in`, async () => {
      lib.extension = backend === 'extension'
      frame.locator = (selector: string) => ({ exists: async () => selector === '#user-menu-authenticated' })
      await render()
      await vi.waitFor(() => expect(recorded()).toEqual(['signed-in']), { timeout: 5_000 })
    })
  }

  // what a page with neither menu by the deadline showed on production on 2026-11-10: the raw 'Login state check timed out'
  test('a page that never says who is signed in ends on one translated line, with Retry, and remembers nothing', async () => {
    frame.locator = () => ({ exists: async () => false })
    try {
      vi.useFakeTimers()
      await startLanguage({ language: 'de', languages: ['de-DE'] })
      const host = await render()
      await vi.advanceTimersByTimeAsync(35_000)
      expect(host.querySelector('.overlay')?.textContent).toBe('Keine Antwort von Crunchyroll. Versuch es noch einmal.Erneut versuchen')
      expect(recorded()).toEqual([])
    } finally {
      vi.useRealTimers()
      await startLanguage({ language: 'en', languages: ['en-US'] })
    }
  })

  test('a check that gets no answer remembers nothing', async () => {
    frame.locator = () => ({ exists: async () => { throw new Error('The page went away') } })
    const host = await render()
    await vi.waitFor(() => expect(host.textContent).toContain('The page went away'), { timeout: 5_000 })
    expect(recorded()).toEqual([])
  })
})

// what the watch page is told, for a party to follow: the tracks by id, and busy while a switch runs
describe('the tracks served to the watch page', () => {
  const TRACKS: CrunchyrollTracks = {
    subtitles: { options: [{ id: 'English', label: 'English' }, { id: 'Deutsch', label: 'Deutsch' }], selectedId: 'English', offLabel: 'Off' },
    audio: { options: [{ id: 'Japanese', label: 'Japanese' }, { id: 'English#2', label: 'English' }], selectedId: 'Japanese' },
    quality: { options: [{ id: 'Highest Available', label: 'Highest Available' }, { id: 'Data Saver', label: 'Data Saver' }], selectedId: 'Highest Available' },
  }
  const lastServed = () => served.mock.calls.at(-1) as [EmbedTracks, (kind: TrackKind, id: string | null) => void]

  // a signed-in page whose video is up, so the player discovers its tracks
  const load = async (languages?: TrackLanguages) => {
    lib.extension = true
    frame.locator = (selector: string) => ({
      exists: async () => selector === '#user-menu-authenticated' || selector === 'video',
      videoElement: async () => Object.assign(new EventTarget(), { duration: 1440 }),
    }) as unknown as ReturnType<typeof frame.locator>
    Object.assign(frame, { evaluate: () => new Promise(() => {}) })
    return render(languages)
  }
  const playing = async (languages?: TrackLanguages) => {
    await load(languages)
    await vi.waitFor(() => expect(lastServed()[0].subtitles).toBeTruthy(), { timeout: 5_000 })
  }

  beforeEach(() => {
    served.mockClear()
    controls.discover.mockReset().mockResolvedValue(TRACKS)
    controls.select.mockReset()
  })

  test('both lists by id, with the subtitles off as null and a track Crunchyroll will not switch to left out', async () => {
    const subtitles = { ...TRACKS.subtitles!, options: [...TRACKS.subtitles!.options, { id: 'Italiano', label: 'Italiano', disabled: true }], selectedId: null }
    controls.discover.mockResolvedValue({ ...TRACKS, subtitles })
    await playing()
    expect(lastServed()[0]).toEqual({
      subtitles: { ids: ['English', 'Deutsch'], selected: null },
      audio: { ids: ['Japanese', 'English#2'], selected: 'Japanese' },
      busy: false,
    })
  })

  test('Crunchyroll\'s qualities go to the player\'s menu, whose pick switches Crunchyroll\'s, and stay out of the watch page', async () => {
    controls.select.mockResolvedValue({ ...TRACKS, quality: { ...TRACKS.quality!, selectedId: 'Data Saver' } })
    await playing()
    expect(skin.quality!.selection).toMatchObject(TRACKS.quality!)
    expect(lastServed()[0]).not.toHaveProperty('quality')

    await skin.quality!.selection.select('Data Saver')
    expect(controls.select.mock.calls.map(([, , kind, id]) => [kind, id])).toEqual([['quality', 'Data Saver']])
    await vi.waitFor(() => expect(skin.quality!.selection.selectedId).toBe('Data Saver'))
  })

  test('a pick from the page switches that kind of track', async () => {
    controls.select.mockResolvedValue(TRACKS)
    await playing()
    lastServed()[1]('subtitles', 'Deutsch')
    lastServed()[1]('audio', 'English#2')
    await vi.waitFor(() => expect(controls.select).toHaveBeenCalledTimes(2))
    expect(controls.select.mock.calls.map(([, , kind, id]) => [kind, id])).toEqual([['subtitles', 'Deutsch'], ['audio', 'English#2']])
  })

  test('busy while a switch from the player\'s own menu runs', async () => {
    const done = Promise.withResolvers<CrunchyrollTracks>()
    controls.select.mockReturnValue(done.promise)
    await playing()
    void skin.audioTracks!.selection.select('English#2')
    await vi.waitFor(() => expect(lastServed()[0].busy).toBe(true))
    done.resolve(TRACKS)
    await vi.waitFor(() => expect(lastServed()[0].busy).toBe(false))
  })

  // handed over by the watch page, and switched to before any list is served, so a party hears the preferred tracks
  // as where this player starts
  describe('the languages the player starts in', () => {
    const picks = () => controls.select.mock.calls.map(([, , kind, id]) => [kind, id])
    const firstServed = () => (served.mock.calls as unknown as [EmbedTracks][]).map(([tracks]) => tracks).find(tracks => tracks.subtitles)!
    const switched: CrunchyrollTracks = {
      ...TRACKS,
      subtitles: { ...TRACKS.subtitles!, selectedId: null },
      audio: { ...TRACKS.audio!, selectedId: 'English#2' },
    }

    test('are switched to as the episode loads, before the tracks are served', async () => {
      controls.select.mockImplementation(async (_frame, _video, kind: 'audio' | 'subtitles') =>
        kind === 'audio' ? { ...TRACKS, audio: switched.audio } : switched)
      await playing({ audio: 'eng', subtitles: null })
      expect(picks()).toEqual([['audio', 'English#2'], ['subtitles', null]])
      expect(firstServed()).toMatchObject({ audio: { selected: 'English#2' }, subtitles: { selected: null } })
      expect(skin.audioTracks!.selection.selectedId).toBe('English#2')
    })

    test('leave the tracks alone when the episode has none in them, or already plays them', async () => {
      await playing({ audio: 'Japanese', subtitles: 'Français' })
      expect(picks()).toEqual([])
    })

    test('are switched to in the first look that lists tracks, and in no later one', async () => {
      controls.discover.mockResolvedValueOnce({ audio: TRACKS.audio }).mockResolvedValue(TRACKS)
      controls.select.mockResolvedValue({ audio: switched.audio })
      await playing({ audio: 'English', subtitles: 'Deutsch' })
      expect(picks()).toEqual([['audio', 'English#2']])
    })

    test('a look that lists nothing waits for the next', async () => {
      const second = Promise.withResolvers<CrunchyrollTracks>()
      controls.discover.mockResolvedValueOnce({}).mockReturnValueOnce(second.promise).mockResolvedValue(TRACKS)
      controls.select.mockResolvedValue({ ...TRACKS, audio: switched.audio })
      await load({ audio: 'English' })
      await vi.waitFor(() => expect(controls.discover).toHaveBeenCalledTimes(2), { timeout: 5_000 })
      expect(skin.expose).toBe(false)
      second.resolve(TRACKS)
      await vi.waitFor(() => expect(skin.expose).toBe(true))
      expect(picks()).toEqual([['audio', 'English#2']])
    })

    test('match the subtitles against the list the audio switched to', async () => {
      // a dub lists subtitles of its own
      const dubbed = { ...TRACKS, audio: switched.audio, subtitles: { options: [{ id: 'English', label: 'English' }, { id: 'Español', label: 'Español' }], selectedId: null, offLabel: 'Off' } }
      controls.select.mockImplementation(async (_frame, _video, kind: 'audio' | 'subtitles') =>
        kind === 'audio' ? dubbed : { ...dubbed, subtitles: { ...dubbed.subtitles, selectedId: 'Español' } })
      await playing({ audio: 'English', subtitles: 'Español' })
      expect(picks()).toEqual([['audio', 'English#2'], ['subtitles', 'Español']])
    })

    // a switch puts the stream back where it was when it began, which would undo the page's seek to where the viewer stopped
    describe('the watch page drives the player', () => {
      test('once they are switched to, and busy until then', async () => {
        const done = Promise.withResolvers<CrunchyrollTracks>()
        controls.select.mockReturnValue(done.promise)
        await load({ audio: 'English' })
        await vi.waitFor(() => expect(lastServed()[0].busy).toBe(true), { timeout: 5_000 })
        expect(skin.remote).toBeTruthy()
        expect(skin.expose).toBe(false)
        done.resolve({ ...TRACKS, audio: switched.audio })
        await vi.waitFor(() => expect(skin.expose).toBe(true))
        expect(lastServed()[0].busy).toBe(false)
      })

      test('and is not busy once a switch to them fails', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {})
        const done = Promise.withResolvers<CrunchyrollTracks>()
        controls.select.mockReturnValue(done.promise)
        await load({ audio: 'English' })
        await vi.waitFor(() => expect(lastServed()[0].busy).toBe(true), { timeout: 5_000 })
        done.reject(new Error('Crunchyroll did not apply the audio option'))
        await vi.waitFor(() => expect(lastServed()[0].busy).toBe(false))
        expect(skin.expose).toBe(true)
      })

      test('once a look lists one kind, while discovery looks for the other', async () => {
        controls.discover.mockResolvedValueOnce({ audio: TRACKS.audio }).mockReturnValue(new Promise(() => {}))
        await load({ audio: 'Japanese' })
        await vi.waitFor(() => expect(controls.discover).toHaveBeenCalledTimes(2), { timeout: 5_000 })
        expect(skin.expose).toBe(true)
      })

      test('once a look fails, and no later look switches', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {})
        const second = Promise.withResolvers<CrunchyrollTracks>()
        controls.discover.mockRejectedValueOnce(new Error('Crunchyroll menu did not open')).mockReturnValueOnce(second.promise)
        await load({ audio: 'English' })
        await vi.waitFor(() => expect(controls.discover).toHaveBeenCalledTimes(2), { timeout: 5_000 })
        expect(skin.expose).toBe(true)
        second.resolve(TRACKS)
        await vi.waitFor(() => expect(lastServed()[0].subtitles).toBeTruthy())
        expect(picks()).toEqual([])
      })

      test('once discovery ends with nothing listed', async () => {
        controls.discover.mockResolvedValue({})
        await load({ audio: 'English' })
        await vi.waitFor(() => expect(controls.discover).toHaveBeenCalledTimes(5), { timeout: 5_000 })
        await vi.waitFor(() => expect(skin.expose).toBe(true), { timeout: 2_000 })
      })

      test('on the next video, whatever the look on the one it replaced does afterwards', async () => {
        const first = Promise.withResolvers<CrunchyrollTracks>()
        controls.discover.mockReturnValueOnce(first.promise)
        const host = await load({ audio: 'Japanese' })
        await vi.waitFor(() => expect(controls.discover).toHaveBeenCalledTimes(1), { timeout: 5_000 })
        const replaced = skin.remote
        act(() => { renderInto(withIntl(<CrunchyrollPlayer url={`${EPISODE}-next`} mediaUri="" episodeUri="" sourceUri="" languages={{ audio: 'Japanese' }} />), host) })
        await vi.waitFor(() => {
          expect(skin.remote).toBeTruthy()
          expect(skin.remote).not.toBe(replaced)
          expect(skin.expose).toBe(true)
        }, { timeout: 5_000 })
        first.resolve(TRACKS)
        await new Promise(resolve => setTimeout(resolve, 50))
        expect(skin.expose).toBe(true)
      })
    })

    // STUB-352 (players start in the viewer's language): the settings as the embed reads them, Automatic in the
    // viewer's language, on an episode in three audio languages whose subtitles start off
    describe('in the viewer\'s language', () => {
      const SEVERAL: CrunchyrollTracks = {
        audio: { options: [{ id: 'ja-JP', label: 'Japanese' }, { id: 'en-US', label: 'English' }, { id: 'fr-FR', label: 'Français' }], selectedId: 'ja-JP' },
        subtitles: { options: [{ id: 'en-US', label: 'English' }, { id: 'fr-FR', label: 'Français' }, { id: 'es-419', label: 'Español (América Latina)' }], selectedId: null, offLabel: 'Off' },
      }
      const settings = (language: string, kept: Record<string, string> = {}) => readTrackLanguages(key => kept[key] ?? null, language)
      const starts = async (languages: TrackLanguages, tracks = SEVERAL) => {
        controls.discover.mockResolvedValue(tracks)
        let now = tracks
        controls.select.mockImplementation(async (_frame, _video, kind: 'audio' | 'subtitles', id: string | null) =>
          now = { ...now, [kind]: { ...now[kind]!, selectedId: id } })
        await playing(languages)
        return { picks: picks(), first: firstServed() }
      }

      test('a French viewer on an episode with a French dub: the dub, subtitles left off', async () => {
        const { picks, first } = await starts(settings('fr-FR'))
        expect(picks).toEqual([['audio', 'fr-FR']])
        expect(first).toMatchObject({ audio: { selected: 'fr-FR' }, subtitles: { selected: null } })
      })

      test('a French viewer on an episode without one: the original, French subtitles', async () => {
        const { picks } = await starts(settings('fr-FR'), { ...SEVERAL, audio: { options: SEVERAL.audio!.options.slice(0, 2), selectedId: 'ja-JP' } })
        expect(picks).toEqual([['subtitles', 'fr-FR']])
      })

      test('an English viewer on a Japanese episode with English subtitles: Japanese, English subtitles', async () => {
        const { picks } = await starts(settings('en-US'), { ...SEVERAL, audio: { options: SEVERAL.audio!.options.slice(0, 1), selectedId: 'ja-JP' } })
        expect(picks).toEqual([['subtitles', 'en-US']])
      })

      test('with subtitles always shown: the dub, and subtitles in its language', async () => {
        const { picks } = await starts(settings('fr-FR', { [ALWAYS_SUBTITLES_KEY]: 'on' }))
        expect(picks).toEqual([['audio', 'fr-FR'], ['subtitles', 'fr-FR']])
      })

      test('with Original audio: Crunchyroll\'s own, and subtitles in the viewer\'s language', async () => {
        const { picks } = await starts(settings('fr-FR', { [AUDIO_LANGUAGE_KEY]: 'original' }))
        expect(picks).toEqual([['subtitles', 'fr-FR']])
      })

      test('a pick made in a player wins: its audio, and subtitles for that audio', async () => {
        const { picks } = await starts(settings('fr-FR', { [AUDIO_LANGUAGE_KEY]: 'English', [SUBTITLE_LANGUAGE_KEY]: 'Español (América Latina)' }))
        expect(picks).toEqual([['audio', 'en-US'], ['subtitles', 'es-419']])
      })

      test('a Latin American Spanish viewer: the Latin American dub, past the one from Spain', async () => {
        const audio = { options: [{ id: 'ja-JP', label: 'Japanese' }, { id: 'es-ES', label: 'Español (España)' }, { id: 'es-419', label: 'Español (América Latina)' }], selectedId: 'ja-JP' }
        const { picks } = await starts(settings('es-419'), { ...SEVERAL, audio })
        expect(picks).toEqual([['audio', 'es-419']])
      })

      test('subtitles turned off in a player stay off, and the subtitles shown are turned off', async () => {
        const { picks } = await starts(settings('fr-FR', { [SUBTITLE_LANGUAGE_KEY]: 'off' }), { ...SEVERAL, subtitles: { ...SEVERAL.subtitles!, selectedId: 'en-US' } })
        expect(picks).toEqual([['audio', 'fr-FR'], ['subtitles', null]])
      })
    })

    test('a switch Crunchyroll refuses leaves the tracks it reads afterwards', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {})
      controls.select.mockRejectedValue(new Error('Crunchyroll did not apply the audio option'))
      // what its menu shows once the switch gave up, here half done
      controls.discover.mockResolvedValueOnce(TRACKS).mockResolvedValue(switched)
      await playing({ audio: 'English' })
      expect(picks()).toEqual([['audio', 'English#2']])
      expect(firstServed().audio).toEqual({ ids: ['Japanese', 'English#2'], selected: 'English#2' })
    })
  })

  for (const outcome of ['succeeds', 'fails'] as const) {
    test(`busy while a switch runs, and not once it ${outcome}`, async () => {
      const done = Promise.withResolvers<CrunchyrollTracks>()
      controls.select.mockReturnValue(done.promise)
      await playing()
      lastServed()[1]('audio', 'English#2')
      await vi.waitFor(() => expect(lastServed()[0].busy).toBe(true))

      if (outcome === 'succeeds') done.resolve(TRACKS)
      else done.reject(new Error('Crunchyroll did not apply the audio option'))
      await vi.waitFor(() => expect(lastServed()[0].busy).toBe(false))
    })
  }
})
