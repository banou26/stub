import { mount, unmount, withIntl } from '../components/dom'
import { act } from 'preact/test-utils'
import { expect, test, vi } from 'vite-plus/test'

const open = vi.hoisted(() => vi.fn())
vi.mock('@fkn/lib', () => ({ packages: { mount: open } }))
vi.mock('../../../src/router/read/publisher', () => ({ stage: {} }))

const { PluginReader } = await import('../../../src/router/read/plugin-reader')
const reader = { pluginUri: 'npm:example', origin: 'example', name: 'Example', bookUri: 'example:book' }

test.each([false, true])('leaving a chapter closes the reader even during startup (pending %s)', async pending => {
  const gate = Promise.withResolvers<void>()
  const failed = vi.fn()
  const read = vi.fn(async () => true)
  const released: boolean[] = []
  open.mockImplementationOnce(async (_uri, { iframe }) => {
    if (pending) await gate.promise
    return {
      remote: { origin: reader.origin, read },
      closed: new Promise(() => {}),
      unmount: () => { released.push(iframe.isConnected) },
    }
  })
  const host = mount(withIntl(<PluginReader reader={reader} uri="example:1" failed={failed}/>))
  await act(async () => { await Promise.resolve() })
  unmount(host)
  const signal = open.mock.lastCall![1].signal
  await act(async () => { gate.resolve() })
  if (pending) expect(signal?.aborted).toBe(true)
  expect(released).toEqual([!pending])
  expect(read).toHaveBeenCalledTimes(pending ? 0 : 1)
  expect(failed).not.toHaveBeenCalled()
})
