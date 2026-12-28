import { beforeEach, expect, test, vi } from 'vite-plus/test'

import { openJournal } from '../../../src/tracking/journal'
import { joinedPath } from '../../../src/tracking/account-link'
import { rewindSession } from '../../../src/tracking/rewind-session'
import { memoryStore } from '../tracking/memory-store'
import { exportList } from '../../../src/worker/list-export'

const mocked = vi.hoisted(() => ({
  open: vi.fn(), stop: vi.fn(), unsubscribe: vi.fn(), listen: vi.fn(),
}))
vi.mock('../../../src/sources/stub/tracker', () => ({ openTrackingView: mocked.open }))
vi.mock('../../../src/worker/trackers', () => ({
  trackers: [{ extractor: { origin: 'simkl' }, client: {
    subscription: () => ({ subscribe: (next: unknown) => { mocked.listen(next); return { unsubscribe: mocked.unsubscribe } } }),
  } }],
}))

beforeEach(() => { vi.clearAllMocks() })

const setup = async () => {
  const journal = await openJournal(memoryStore('mine'), { now: () => 1780000000000, uuid: () => 'only-here' })
  await journal.save({ kind: 'catalogue', ids: ['anilist:9'], keys: [] }, { title: 'Example', progress: 7 })
  const listing = vi.fn(async () => ({ ok: [{ path: joinedPath('mine'), updatedAt: 'now' }] }))
  const unlocked = vi.fn(async () => true)
  let change = () => {}
  mocked.open.mockImplementation(async (invalidate: () => void) => {
    const view = rewindSession({
      journal,
      disk: { session: async () => ({ id: 'mine', scope: 'account', uploaded: 0 }) },
      cloud: { list: listing, unlocked },
      link: {
        status: () => ({ where: 'account', signedIn: true, locked: false, error: null, held: 0, waiting: false }),
        onStatus: () => mocked.stop,
      },
    }, invalidate)
    change = view.changed
    return view
  })
  return { journal, listing, unlocked, change: () => change() }
}

const all = { trackers: ['stub', 'simkl'] as ('stub' | 'simkl')[], history: true }

test('a locked or unverified account does not start the selected third-party reads', async () => {
  const { unlocked, listing } = await setup()
  unlocked.mockResolvedValueOnce(false)
  expect(await exportList(all, new AbortController().signal)).toEqual({ state: 'locked' })
  listing.mockResolvedValueOnce({ ok: [] })
  expect(await exportList(all, new AbortController().signal)).toEqual({ state: 'unavailable' })
  expect(mocked.listen).not.toHaveBeenCalled()
  expect(mocked.stop).toHaveBeenCalledTimes(2)
})

test.each(['switch', 'clear', 'cancel'])('an export retires its subscription on %s and drops the previous data', async action => {
  const { journal, change } = await setup()
  const task = new AbortController()
  const reply = exportList(all, task.signal)
  await vi.waitFor(() => expect(mocked.listen).toHaveBeenCalledOnce())
  if (action === 'switch') change()
  if (action === 'clear') await journal.clearHistory()
  if (action === 'cancel') task.abort()
  expect(await reply).toEqual({ state: 'stale' })
  expect(mocked.unsubscribe).toHaveBeenCalledOnce()
  expect(mocked.stop).toHaveBeenCalledOnce()
})

test('the account check of a slow start, over before the list is read, refuses nothing, and a later switch still does', async () => {
  const { change } = await setup()
  const open = mocked.open.getMockImplementation()!
  // the snapshot waits for that check (linkLock, sources/stub/tracker.ts), so the list it reads is the checked one
  mocked.open.mockImplementation(async (invalidate: () => void) => {
    const view = await open(invalidate)
    return { ...view, snapshot: (select: never) => { view.changed(); return view.snapshot(select) } }
  })
  expect(await exportList({ trackers: ['stub'], history: false }, new AbortController().signal)).toMatchObject({ state: 'ready' })
  const reply = exportList(all, new AbortController().signal)
  await vi.waitFor(() => expect(mocked.listen).toHaveBeenCalledOnce())
  change()
  expect(await reply).toEqual({ state: 'stale' })
  expect(mocked.unsubscribe).toHaveBeenCalledOnce()
})
