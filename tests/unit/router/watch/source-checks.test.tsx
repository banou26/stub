// Install the document before Emotion reads it.
import { button, mount, unmount, withIntl } from '../../components/dom'

import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { render as draw } from 'preact'
import { act } from 'preact/test-utils'

const account = vi.hoisted(() => ({ change: (_: { switched: boolean }) => {} }))
vi.mock('@fkn/lib/account', () => ({ onChange: async (listen: typeof account.change) => {
  account.change = listen
  return () => { account.change = () => {} }
} }))
const attach = vi.hoisted(() => vi.fn())
vi.mock('@fkn/lib', async importOriginal => ({
  ...await importOriginal<typeof import('@fkn/lib')>(),
  attachFrame: attach,
}))
const worker = vi.hoisted(() => ({ remoteCheck: vi.fn(), finishSourceCheck: vi.fn() }))
vi.mock('../../../../src/worker', () => worker)

const { default: SourceChecks } = await import('../../../../src/router/watch/source-checks')
const CHECK = { id: 1, url: 'https://mixsrc.example/browse/?imdb_id=tt1375666', passed: 'table.search-table' }
const MIXSRC = { origin: 'mixsrc', name: 'mixsrc.example', icon: null }
const FILMSRC = { origin: 'filmsrc', name: 'FilmSource', icon: null }
const go = vi.fn()
const exists = vi.fn()
const locator = vi.fn(() => ({ exists }))
const frame = { goto: go, locator }

let host: HTMLElement
const flush = async (ms = 0) => {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms) })
  await act(async () => { await vi.advanceTimersByTimeAsync(0) })
}
const render = async (sources = [MIXSRC], settled = true, episode = 1) => {
  const tree = withIntl(<SourceChecks key={episode} sources={sources} settled={() => settled}/>)
  act(() => { draw(tree, host) })
  await flush()
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.resetAllMocks()
  worker.remoteCheck.mockResolvedValue(CHECK)
  worker.finishSourceCheck.mockResolvedValue(undefined)
  attach.mockResolvedValue(frame)
  go.mockResolvedValue(undefined)
  exists.mockResolvedValue(false)
  host = mount(null)
})
afterEach(() => {
  unmount(host)
  vi.useRealTimers()
})

test('opens the check inline on the shared session after the search settles, even across later lookups', async () => {
  await render([MIXSRC], false)
  expect(worker.remoteCheck).not.toHaveBeenCalled()
  await render()
  const iframe = host.querySelector('iframe')
  expect(iframe?.title).toContain(MIXSRC.name)
  expect(button(host, 'Verify')).toBeUndefined()
  expect(attach).toHaveBeenCalledWith({ iframe, domains: ['mixsrc.example'], cookies: 'persistent', onClose: expect.any(Function) })
  expect(go).toHaveBeenCalledWith(CHECK.url, expect.objectContaining({ waitUntil: 'commit' }))
  await render([MIXSRC, FILMSRC], false)
  await render([MIXSRC, FILMSRC])
  expect(host.querySelector('iframe')).toBe(iframe)
  expect(attach).toHaveBeenCalledTimes(1)
  expect(worker.finishSourceCheck).not.toHaveBeenCalled()
})

test('only the success selector resumes the search once, including after a redirect', async () => {
  exists.mockRejectedValueOnce(new Error('loading')).mockResolvedValueOnce(false).mockResolvedValue(true)
  await render()
  await flush(1000)
  expect(worker.finishSourceCheck).not.toHaveBeenCalled()
  await flush(1000)
  expect(locator).toHaveBeenCalledWith(CHECK.passed)
  expect(host.querySelector('iframe')).toBeNull()
  await render([MIXSRC], false)
  await render()
  await flush(3000)
  expect(attach).toHaveBeenCalledTimes(1)
  expect(worker.finishSourceCheck).toHaveBeenCalledExactlyOnceWith('mixsrc', 1, 'passed')
})

test('Close dismisses a pending read without retrying it, even if the source settles again', async () => {
  const pending = Promise.withResolvers<boolean>()
  exists.mockReturnValueOnce(pending.promise)
  await render()
  expect(exists).toHaveBeenCalledOnce()
  button(host, 'Close')!.click()
  pending.resolve(true)
  await flush()
  await render([MIXSRC], false)
  await render()
  await flush(3000)
  expect(host.querySelector('iframe')).toBeNull()
  expect(worker.finishSourceCheck).toHaveBeenCalledExactlyOnceWith('mixsrc', 1, 'dismissed')
  expect(attach).toHaveBeenCalledTimes(1)
  await render([MIXSRC], true, 2)
  expect(attach).toHaveBeenCalledTimes(2)
})

test('a disabled or disconnected source drops its late answer and pending attachment', async () => {
  const pending = Promise.withResolvers<typeof CHECK>()
  worker.remoteCheck.mockReturnValueOnce(pending.promise)
  await render()
  await render([])
  pending.resolve(CHECK)
  await flush()
  expect(attach).not.toHaveBeenCalled()
  const attaching = Promise.withResolvers<typeof frame>()
  attach.mockReturnValueOnce(attaching.promise)
  await render()
  expect(attach).toHaveBeenCalledOnce()
  await render([])
  attaching.resolve(frame)
  await flush()
  expect(go).not.toHaveBeenCalled()
  expect(worker.finishSourceCheck).not.toHaveBeenCalled()
})

test('unmount cancels a navigation before it can read the next page', async () => {
  const loading = Promise.withResolvers<void>()
  go.mockReturnValueOnce(loading.promise)
  await render()
  expect(go).toHaveBeenCalledOnce()
  act(() => { draw(null, host) })
  loading.resolve()
  await flush(3000)
  expect(exists).not.toHaveBeenCalled()
  expect(worker.finishSourceCheck).not.toHaveBeenCalled()
})

test('a second source waits its turn and cannot be completed by the previous frame', async () => {
  worker.remoteCheck.mockResolvedValueOnce(CHECK).mockResolvedValueOnce({ ...CHECK, id: 2, url: 'https://film.example/check' })
  await render([MIXSRC, FILMSRC])
  expect(host.querySelectorAll('iframe')).toHaveLength(1)
  const first = host.querySelector('iframe')
  const close = attach.mock.calls[0]![0].onClose
  button(host, 'Close')!.click()
  await flush()
  close()
  await flush()
  expect(host.querySelector('iframe')).not.toBe(first)
  expect(host.querySelector('iframe')?.title).toContain(FILMSRC.name)
  expect(host.textContent).toContain('film.example')
  exists.mockResolvedValue(true)
  await flush(1000)
  expect(worker.finishSourceCheck.mock.calls).toEqual([['mixsrc', 1, 'dismissed'], ['filmsrc', 2, 'passed']])
})

test('an attachment failure or a lost broker leaves Close and an explicit Retry', async () => {
  attach.mockRejectedValueOnce(new Error('refused'))
  await render()
  await flush(3000)
  expect(attach).toHaveBeenCalledOnce()
  expect(host.querySelector('iframe')).toBeNull()
  button(host, 'Retry')!.click()
  await flush()
  expect(go).toHaveBeenCalledOnce()
  attach.mock.calls[1]![0].onClose()
  await flush()
  expect(host.querySelector('iframe')).toBeNull()
  expect(button(host, 'Retry')).toBeDefined()
  button(host, 'Close')!.click()
  await flush()
  expect(worker.finishSourceCheck).toHaveBeenCalledExactlyOnceWith('mixsrc', 1, 'dismissed')
})

test('empty and rejected answers never open a frame', async () => {
  worker.remoteCheck.mockRejectedValueOnce(new Error('gone')).mockResolvedValueOnce(undefined)
  await render([MIXSRC, FILMSRC])
  expect(attach).not.toHaveBeenCalled()
})

test('changing accounts drops the previous viewer’s checks, renewing the same session keeps them', async () => {
  const pending = Promise.withResolvers<boolean>()
  exists.mockReturnValueOnce(pending.promise)
  await render([MIXSRC, FILMSRC])
  account.change({ switched: false })
  await flush()
  expect(host.querySelector('iframe')).toBeTruthy()
  account.change({ switched: true })
  await flush()
  pending.resolve(true)
  await flush()
  expect(host.querySelector('iframe')).toBeNull()
  expect(worker.finishSourceCheck).not.toHaveBeenCalled()
  expect(attach).toHaveBeenCalledOnce()
})
