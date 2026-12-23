// FIRST, and it has to stay first: ../../components/dom installs the document that @emotion/react
// reads at module scope. See the file for what happens when it does not.
import { mount, unmount, withIntl } from '../../components/dom'

import type { ComponentChildren } from 'preact'

import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test'

// The Netflix player's attach, rendered for real against a mocked lib: Netflix plays on the extension
// alone, and since @fkn/lib 0.9.42 the jar picks the backend, so the attach names the browser's own
// cookies, and a page with no extension gets one install prompt (the lib's) rather than one per retry.

const lib = vi.hoisted(() => ({ extension: false, attachFrame: vi.fn() }))
vi.mock('@fkn/lib', async importOriginal => ({
  ...await importOriginal<typeof import('@fkn/lib')>(),
  attachFrame: lib.attachFrame,
  isExtensionExposed: () => lib.extension,
}))

// the media player skin needs a real media to draw anything, and none of it is under test here
vi.mock('../../../../src/sources/unogs/nf-videojs-player', () => ({
  default: ({ children }: { children?: ComponentChildren }) => <div className="skin">{children}</div>,
}))

const { default: NetflixPlayer } = await import('../../../../src/sources/unogs/player')
const { startLanguage } = await import('../../../../src/i18n')

const EPISODE = 'https://www.netflix.com/watch/80000000'
const NEEDS_EXTENSION = 'Netflix playback currently needs the FKN browser extension.'

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

const hosts: HTMLElement[] = []
const render = () => {
  const host = mount(withIntl(<NetflixPlayer url={EPISODE} mediaUri="" episodeUri="" sourceUri="" />))
  hosts.push(host)
  return host
}

// Model an attachment without Site data. FKN still allows structural checks and access to the video.
const netflix = (html: string) => {
  lib.extension = true
  const page = document.createElement('div')
  page.innerHTML = html
  const goto = vi.fn(async () => {})
  const videoElement = vi.fn(async () => page.querySelector('video'))
  const denied = vi.fn(() => { throw new Error('Site data required') })
  lib.attachFrame.mockResolvedValue({
    goto, addStyleTag: async () => {},
    locator: (selector: string) => {
      if (/\[(href|action|src|aria-label|title)\s*[*^$|~]?=/i.test(selector)) return denied()
      const find = () => page.querySelector(selector)
      return {
        getByText: denied,
        exists: async () => !!find(),
        first: () => ({ isVisible: async () => !find()?.closest('[hidden]') }),
        videoElement,
      }
    },
  })
  return { page, goto, videoElement, denied }
}

beforeEach(() => {
  lib.extension = false
  lib.attachFrame.mockReset()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  while (hosts.length) unmount(hosts.pop()!)
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('attaching the Netflix frame', () => {
  test("asks for the browser's own cookies, which only the extension serves", async () => {
    lib.extension = true
    lib.attachFrame.mockReturnValue(new Promise(() => {}))
    render()
    await vi.waitFor(() => expect(lib.attachFrame).toHaveBeenCalledTimes(1))
    expect(lib.attachFrame).toHaveBeenCalledWith(expect.objectContaining({ domains: expect.arrayContaining(['www.netflix.com']), cookies: 'native' }))
  })

  test('with no extension, a refused attach shows that Netflix needs it, and is not tried again', async () => {
    lib.attachFrame.mockRejectedValue(new Error('The FKN WebExtension is not installed, enabled or not exposed on this page.'))
    const host = render()
    await vi.waitFor(() => expect(host.textContent).toContain(NEEDS_EXTENSION))
    // past the first retry's 300 ms backoff
    await sleep(500)
    expect(lib.attachFrame).toHaveBeenCalledTimes(1)
  })

  test('the control: with the extension, a failed attach is tried again', async () => {
    lib.extension = true
    lib.attachFrame.mockRejectedValueOnce(new Error('the content script was not ready')).mockReturnValue(new Promise(() => {}))
    const host = render()
    await vi.waitFor(() => expect(lib.attachFrame).toHaveBeenCalledTimes(2), { timeout: 2_000 })
    expect(host.textContent).not.toContain(NEEDS_EXTENSION)
  })
})

describe('its words over the frame', () => {
  test('Loading Netflix player... while the frame attaches', () => {
    lib.extension = true
    lib.attachFrame.mockReturnValue(new Promise(() => {}))
    expect(render().querySelector('.overlay')?.textContent).toBe('Loading Netflix player...')
  })

  test('signed out, a line asking to sign in to Netflix and the button opening its login page', async () => {
    const { denied } = netflix('<a data-uia="header-signin-link"></a><video></video>')
    const host = render()
    await vi.waitFor(() => expect(host.querySelector('.overlay button')?.textContent).toBe('Open Netflix Login Page'))
    expect(host.querySelector('.overlay')?.textContent).toBe('Sign in to Netflix to watch.Open Netflix Login Page')
    expect(denied).not.toHaveBeenCalled()
  })

  test('in German, the sign-in line and its button read German', async () => {
    try {
      await startLanguage({ language: 'de', languages: ['de-DE'] })
      netflix('<form><input data-uia="field-userLoginId"></form>')
      const host = render()
      await vi.waitFor(() => expect(host.querySelector('.overlay')?.textContent).toBe('Melde dich bei Netflix an, um zu schauen.Anmeldeseite von Netflix öffnen'))
    } finally {
      await startLanguage({ language: 'en', languages: ['en-US'] })
    }
  })
})

test('a Netflix interruption takes clicks in the same frame and Sign Out returns to sign-in', async () => {
  const { page, goto, videoElement, denied } = netflix('<video></video><div data-uia="nfp-error"><button>Sign Out</button></div>')
  const host = render()
  const frame = host.querySelector('iframe')!
  await vi.waitFor(() => expect(host.querySelector('[data-netflix-error] iframe')).toBe(frame))
  expect(host.querySelector('.overlay')).toBeNull()
  expect(videoElement).not.toHaveBeenCalled()
  page.innerHTML = '<form><input type="password"></form>'
  await vi.waitFor(() => expect(host.querySelector('.overlay button')?.textContent).toBe('Open Netflix Login Page'), { timeout: 2500 })
  expect(host.querySelector('[data-netflix-error]')).toBeNull()
  expect(host.querySelector('iframe')).toBe(frame)
  expect(goto).toHaveBeenCalledTimes(1)
  expect(denied).not.toHaveBeenCalled()
})

test('a hidden error does not take controls away from a working video', async () => {
  const { videoElement, denied } = netflix('<div hidden data-uia="error-container"></div><video></video>')
  const host = render()
  await vi.waitFor(() => expect(videoElement).toHaveBeenCalledOnce())
  expect(host.querySelector('[data-netflix-error], .overlay')).toBeNull()
  expect(denied).not.toHaveBeenCalled()
})

test('when an interruption replaces a playing video, its actions are usable even without an error marker', async () => {
  vi.useFakeTimers()
  const { page, videoElement, denied } = netflix('<video></video>')
  const host = render()
  await vi.advanceTimersByTimeAsync(100)
  expect(videoElement).toHaveBeenCalledOnce()
  page.innerHTML = '<button>Sign Out</button>'
  await vi.advanceTimersByTimeAsync(5_000)
  expect(host.querySelector('[data-netflix-error] iframe')).not.toBeNull()
  page.innerHTML = '<input data-uia="login-field">'
  await vi.advanceTimersByTimeAsync(500)
  expect(host.querySelector('.overlay button')?.textContent).toBe('Open Netflix Login Page')
  expect(denied).not.toHaveBeenCalled()
})

test('an unfamiliar interruption stays usable without reading its words and a later video restores the controls', async () => {
  vi.useFakeTimers()
  const { page, goto, videoElement, denied } = netflix('<div class="watch-video"><button>Sign Out</button></div>')
  const host = render()
  const frame = host.querySelector('iframe')!
  await vi.advanceTimersByTimeAsync(11_000)
  expect(host.querySelector('[data-netflix-error] iframe')).toBe(frame)
  expect(host.querySelector('.overlay')).toBeNull()
  page.innerHTML = '<video></video>'
  await vi.advanceTimersByTimeAsync(600)
  expect(host.querySelector('[data-netflix-error]')).toBeNull()
  expect(host.querySelector('iframe')).toBe(frame)
  expect(videoElement).toHaveBeenCalledOnce()
  expect(goto).toHaveBeenCalledOnce()
  expect(denied).not.toHaveBeenCalled()
})
