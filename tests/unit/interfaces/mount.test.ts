import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { STUB_ID } from '../../../src/interfaces/choice'
import type { UiHost } from '../../../src/plugin-sdk'

const fkn = vi.hoisted(() => ({ list: vi.fn(), mount: vi.fn() }))
vi.mock('@fkn/lib', () => ({ packages: fkn }))

const { connectSurface, checkPin } = await import('../../../src/interfaces/mount')
const pin = { name: 'Test', uri: 'npm:test', installedAt: 5, version: '1.2.0' }

class Frame {
  address = ''
  get src() { return this.address }
  set src(url: string) { this.address = url }
}

const start = (frame: Frame, signal: AbortSignal, lost = vi.fn()) =>
  connectSurface(pin, frame as unknown as HTMLIFrameElement, {} as UiHost, signal, lost)

beforeEach(() => {
  vi.stubGlobal('location', new URL('https://stub.fkn.app/'))
  vi.stubGlobal('HTMLIFrameElement', Frame)
  fkn.list.mockResolvedValue([pin])
})
afterEach(() => {
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})

test('authorization checks the install before the frame starts, including uninstall and update', async () => {
  const controller = new AbortController()
  fkn.list.mockResolvedValueOnce([])
  await expect(start(new Frame(), controller.signal)).rejects.toThrow()
  fkn.list.mockResolvedValueOnce([{ ...pin, version: '2.0.0' }])
  await expect(checkPin(pin, controller.signal)).rejects.toThrow()
  expect(fkn.mount).not.toHaveBeenCalled()
})

test('a same-origin assignment is refused before any document loads', async () => {
  const frame = new Frame()
  fkn.mount.mockImplementation(async (_uri, { iframe }) => { iframe.src = location.origin + '/plugin' })
  await expect(start(frame, new AbortController().signal)).rejects.toThrow('Invalid interface origin')
  expect(frame.address).toBe('')
})

const here = 'https://caller.sdbx.app'
const target = 'https://separate.sdbx.app/panel?mode=preview&lang=en#start'
const mountPage = (address: string) => here + '/__sdbx__/mount.html?' + new URLSearchParams({ address })

test.each([
  ['a direct package', target, true],
  ['a newly installed package through FKN', mountPage(target), true],
  ['the current tenant through FKN', mountPage(here + '/'), false],
  ['a website through FKN', mountPage('https://example.org/'), false],
  ['a second destination', mountPage(target) + '&address=' + encodeURIComponent(here), false],
  ['a nested mount page', mountPage(mountPage(target)), false],
  ['another origin for Stub', mountPage('https://g0a' + STUB_ID.slice('fkn:app:'.length) + '.sdbx.app/'), false],
  ['another local page', here + '/preview?' + new URLSearchParams({ address: target }), false],
  ['a page without a package', here + '/__sdbx__/mount.html', false],
  ['a malformed package address', mountPage('not a URL'), false],
] as const)('checks %s before navigation and preserves the SDK address', async (_name, url, allowed) => {
  vi.stubGlobal('location', new URL(here))
  const frame = new Frame()
  const remote = {}
  fkn.mount.mockImplementation(async (_uri, { iframe }) => {
    iframe.src = url
    return { unmount: vi.fn(), remote, closed: new Promise(() => {}) }
  })
  const controller = new AbortController()
  const opening = start(frame, controller.signal)
  if (allowed) {
    await expect(opening).resolves.toEqual({ pin, remote })
    expect(frame.address).toBe(url)
  } else {
    await expect(opening).rejects.toThrow('Invalid interface origin')
    expect(frame.address).toBe('')
  }
  controller.abort()
})

test('the website itself cannot host the sandbox mount page', async () => {
  const frame = new Frame()
  fkn.mount.mockImplementation(async (_uri, { iframe }) => { iframe.src = mountPage(target).replace(here, location.origin) })
  await expect(start(frame, new AbortController().signal)).rejects.toThrow('Invalid interface origin')
  expect(frame.address).toBe('')
})

test('the address read after mounting must still refer to a separate package', async () => {
  vi.stubGlobal('location', new URL(here))
  const controller = new AbortController()
  const frame = new Frame()
  fkn.mount.mockImplementation(async (_uri, { iframe }) => {
    iframe.src = mountPage(target)
    frame.address = mountPage(here)
    return { unmount: vi.fn(), remote: {}, closed: new Promise(() => {}) }
  })
  await expect(start(frame, controller.signal)).rejects.toThrow('Interface isolation failed')
  controller.abort()
})

test('a late mount is unmounted once even if the provider ignored abort', async () => {
  const pending = Promise.withResolvers<void>()
  const unmount = vi.fn()
  const controller = new AbortController()
  fkn.mount.mockImplementation(async (_uri, { iframe }) => {
    iframe.src = 'https://separate.sdbx.app/'
    await pending.promise
    return { unmount }
  })
  const opening = start(new Frame(), controller.signal)
  await vi.waitFor(() => expect(fkn.mount).toHaveBeenCalledOnce())
  controller.abort()
  pending.resolve()
  await expect(opening).rejects.toThrow()
  expect(unmount).toHaveBeenCalledOnce()
})

test('the selected interface receives only the typed payload and its own disconnect ends the visit', async () => {
  const closed = Promise.withResolvers<void>()
  const lost = vi.fn()
  const unmount = vi.fn()
  const controller = new AbortController()
  const frame = new Frame()
  fkn.mount.mockImplementation(async (_uri, { iframe }) => {
    iframe.src = 'https://separate.sdbx.app/'
    return { unmount, remote: {}, closed: closed.promise }
  })
  await start(frame, controller.signal, lost)
  expect(fkn.mount).toHaveBeenCalledWith(pin.uri, { iframe: frame, signal: controller.signal, protocol: 'stub-ui@1', payload: {} })
  closed.resolve()
  await closed.promise
  expect(lost).toHaveBeenCalledOnce()
  controller.abort()
  expect(unmount).toHaveBeenCalledOnce()
})
