import { beforeEach, expect, test, vi } from 'vite-plus/test'

import { stubStorageResolvers } from '../../../../src/sources/stub/storage-resolvers'
import { DELETE_LIST_ENTRY_DOCUMENT, LISTS_DOCUMENT, SAVE_LIST_ENTRY_DOCUMENT, TRACKING_DOCUMENT } from '../../../../src/worker/tracking-document'
import { providerServer, subscribe, yogaClient } from '../../worker/yoga-client'

const device = vi.hoisted(() => ({
  available: vi.fn(async () => false),
  remount: vi.fn(async () => {}),
  flush: vi.fn(async () => {}),
  promises: {
    readFile: vi.fn(async (name: string) => {
      if (name === 'tracking/v1/device.json') return JSON.stringify({ id: 'existing', scope: 'device', uploaded: 0 })
      throw Object.assign(Error('No journal yet'), { code: 'ENOENT' })
    }),
    writeFile: vi.fn(),
    mkdir: vi.fn(),
  },
}))
const listen = vi.hoisted(() => vi.fn(async () => () => {}))
vi.mock('@fkn/lib/opfs', () => device)
vi.mock('../../../../src/tracking/fkn-cloud-live', () => ({ trackerCloud: {}, onTrackerAccountChange: listen }))

beforeEach(() => {
  vi.resetModules()
  vi.clearAllMocks()
  device.available.mockResolvedValue(false)
  device.remount.mockRejectedValue(new DOMException('No device files', 'UnknownError'))
})

test('a tab without device files starts no account link and can recover with the original device', async () => {
  const { stubTrackerLink } = await import('../../../../src/sources/stub/tracker')
  expect(await stubTrackerLink()).toBeUndefined()
  expect(device.remount).not.toHaveBeenCalled()
  expect(listen).not.toHaveBeenCalled()
  device.available.mockResolvedValue(true)
  device.remount.mockResolvedValue(undefined)
  const link = await stubTrackerLink()
  expect(link).toBeDefined()
  expect(await stubTrackerLink()).toBe(link)
  expect(listen).toHaveBeenCalledOnce()
  expect(device.promises.readFile).toHaveBeenCalledWith('tracking/v1/devices/existing.json', expect.anything())
  expect(device.promises.writeFile).not.toHaveBeenCalled()
})

test('a device read failure still reaches the caller when storage is available', async () => {
  device.available.mockResolvedValue(true)
  const { stubTrackerLink } = await import('../../../../src/sources/stub/tracker')
  await expect(stubTrackerLink()).rejects.toMatchObject({ name: 'UnknownError' })
  expect(device.promises.writeFile).not.toHaveBeenCalled()
})

test('a private tab never reports a saved edit or creates an empty list when storage is unavailable', async () => {
  const { resolvers, stubTrackerLink } = await import('../../../../src/sources/stub/tracker')
  const target = providerServer('stub', resolvers, { catalog: async () => ({ lookup: () => undefined }) })
  const storage = providerServer('stub', stubStorageResolvers(stubTrackerLink))
  const uri = 'ag:(anilist:1)'
  const state = subscribe(storage, 'subscription { stubTrackerStorage { signedIn waiting error } }', {})
  const read = subscribe(target, TRACKING_DOCUMENT, { input: { uri } })
  const lists = subscribe(target, LISTS_DOCUMENT, {})
  const error = { message: 'Storage unavailable. Try a regular tab.' }
  try {
    expect(await state.next()).toMatchObject({ data: { stubTrackerStorage: { signedIn: null, waiting: false, error } } })
    expect(await read.next()).toMatchObject({ data: { tracking: { answers: [{ state: 'ERROR', error }] } } })
    expect(await lists.next()).toMatchObject({ data: { viewerLists: { lists: [{ state: 'ERROR', items: [] }] } } })
    const result = await yogaClient(target).mutation(SAVE_LIST_ENTRY_DOCUMENT, {
      input: { uri, trackers: ['stub'], entry: { status: 'WATCHING', progress: 1 } },
    }).toPromise()
    expect(result.data.saveListEntry).toMatchObject([{ outcome: 'FAILED', entry: null, error }])
    const deletion = await yogaClient(target).mutation(DELETE_LIST_ENTRY_DOCUMENT, { input: { uri, trackers: ['stub'] } }).toPromise()
    expect(deletion.data.deleteListEntry).toMatchObject([{ outcome: 'FAILED', entry: null, error }])
    const add = await yogaClient(storage).mutation('mutation { addHeldStubEntries { waiting error } }', {}).toPromise()
    expect(add.data.addHeldStubEntries).toMatchObject({ waiting: false, error })
    expect(device.promises.writeFile).not.toHaveBeenCalled()
    expect(listen).not.toHaveBeenCalled()
  } finally {
    read.close()
    state.close()
    lists.close()
  }
})
