// Install the document before Emotion reads it.
import { mount, unmount, withIntl } from '../../components/dom'

import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { render as draw } from 'preact'
import { act } from 'preact/test-utils'

const account = vi.hoisted(() => ({ change: (_: { switched: boolean }) => {} }))
vi.mock('@fkn/lib/account', () => ({ onChange: async (listen: typeof account.change) => {
  account.change = listen
  return () => { account.change = () => {} }
} }))
const exposed = vi.hoisted(() => vi.fn(() => false))
vi.mock('@fkn/lib', async importOriginal => ({
  ...await importOriginal<typeof import('@fkn/lib')>(),
  isExtensionExposed: exposed,
}))
const worker = vi.hoisted(() => ({ remoteCheck: vi.fn(), finishSourceCheck: vi.fn() }))
vi.mock('../../../../src/worker', () => worker)

const { default: SourceChecks } = await import('../../../../src/router/watch/source-checks')
const CHECK = { id: 1, url: 'https://mixsrc.example/browse/?imdb_id=tt1375666', passed: 'table.search-table' }
const MIXSRC = { origin: 'mixsrc', name: 'mixsrc.example', icon: null }
const FILMSRC = { origin: 'filmsrc', name: 'FilmSource', icon: null }

let host: HTMLElement
const flush = async () => {
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
}
const render = async (sources = [MIXSRC], settled = true, episode = 1) => {
  const tree = withIntl(<SourceChecks key={episode} sources={sources} settled={() => settled}/>)
  act(() => { draw(tree, host) })
  await flush()
}
const badge = (origin: string) => host.querySelector(`[data-check="${origin}"]`)

beforeEach(() => {
  vi.resetAllMocks()
  exposed.mockReturnValue(false)
  worker.remoteCheck.mockResolvedValue(CHECK)
  worker.finishSourceCheck.mockResolvedValue(undefined)
  host = mount(null)
})
afterEach(() => {
  unmount(host)
})

test('after the search settles a checked source shows its name with an Extension badge and never a frame', async () => {
  await render([MIXSRC], false)
  expect(worker.remoteCheck).not.toHaveBeenCalled()
  expect(badge('mixsrc')).toBeNull()
  await render()
  expect(worker.remoteCheck).toHaveBeenCalledExactlyOnceWith('mixsrc')
  expect(badge('mixsrc')?.textContent).toContain('mixsrc.example')
  expect(badge('mixsrc')?.textContent).toContain('Extension')
  expect(badge('mixsrc')?.querySelector('iframe')).toBeNull()
  expect(host.querySelector('iframe')).toBeNull()
  await render([MIXSRC, FILMSRC], false)
  await render([MIXSRC, FILMSRC])
  expect(host.querySelectorAll('[data-check="mixsrc"]')).toHaveLength(1)
})

test('Close dismisses the badge, tells the source, and does not ask it again for this episode', async () => {
  await render()
  badge('mixsrc')!.querySelector('button')!.click()
  await flush()
  expect(worker.finishSourceCheck).toHaveBeenCalledExactlyOnceWith('mixsrc', 1, 'dismissed', undefined)
  expect(badge('mixsrc')).toBeNull()
  await render([MIXSRC], false)
  await render()
  expect(worker.remoteCheck).toHaveBeenCalledExactlyOnceWith('mixsrc')
  await render([MIXSRC], true, 2)
  expect(worker.remoteCheck).toHaveBeenCalledTimes(2)
  expect(badge('mixsrc')).not.toBeNull()
})

test.each([
  ['extension', true, 'extension'],
  ['extension', false, 'cloud'],
  ['cloud', true, 'cloud'],
  ['cloud', false, 'cloud'],
] as const)('%s check with extension exposed=%s reports %s to checkDone on Close', async (backend, available, completed) => {
  exposed.mockReturnValue(available)
  worker.remoteCheck.mockResolvedValueOnce({ ...CHECK, backend })
  await render()
  badge('mixsrc')!.querySelector('button')!.click()
  await flush()
  expect(worker.finishSourceCheck).toHaveBeenCalledExactlyOnceWith('mixsrc', 1, 'dismissed', completed)
})

test('each checked source gets its own badge and closing one leaves the other', async () => {
  worker.remoteCheck.mockResolvedValueOnce(CHECK).mockResolvedValueOnce({ ...CHECK, id: 2, url: 'https://film.example/check' })
  await render([MIXSRC, FILMSRC])
  expect(badge('mixsrc')).not.toBeNull()
  expect(badge('filmsrc')?.textContent).toContain('film.example')
  badge('mixsrc')!.querySelector('button')!.click()
  await flush()
  expect(worker.finishSourceCheck.mock.calls).toEqual([['mixsrc', 1, 'dismissed', undefined]])
  expect(badge('mixsrc')).toBeNull()
  expect(badge('filmsrc')).not.toBeNull()
  badge('filmsrc')!.querySelector('button')!.click()
  await flush()
  expect(worker.finishSourceCheck.mock.calls).toEqual([
    ['mixsrc', 1, 'dismissed', undefined],
    ['filmsrc', 2, 'dismissed', undefined],
  ])
})

test('a source removed before its check answers never shows a badge', async () => {
  const pending = Promise.withResolvers<typeof CHECK>()
  worker.remoteCheck.mockReturnValueOnce(pending.promise)
  await render([MIXSRC])
  await render([])
  pending.resolve(CHECK)
  await flush()
  expect(badge('mixsrc')).toBeNull()
  expect(worker.finishSourceCheck).not.toHaveBeenCalled()
})

test('empty and rejected answers never show a badge', async () => {
  worker.remoteCheck.mockRejectedValueOnce(new Error('gone')).mockResolvedValueOnce(undefined)
  await render([MIXSRC, FILMSRC])
  expect(host.querySelector('[data-check]')).toBeNull()
})

test('changing accounts drops the badges, renewing the same session keeps them', async () => {
  await render([MIXSRC, FILMSRC])
  account.change({ switched: false })
  await flush()
  expect(badge('mixsrc')).not.toBeNull()
  account.change({ switched: true })
  await flush()
  expect(host.querySelector('[data-check]')).toBeNull()
  expect(worker.finishSourceCheck).not.toHaveBeenCalled()
})

test('unmount ignores a late check answer', async () => {
  const pending = Promise.withResolvers<typeof CHECK>()
  worker.remoteCheck.mockReturnValueOnce(pending.promise)
  await render()
  act(() => { draw(null, host) })
  pending.resolve(CHECK)
  await flush()
  expect(host.textContent).toBe('')
})
