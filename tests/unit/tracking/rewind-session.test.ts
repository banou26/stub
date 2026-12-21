import { expect, test, vi } from 'vite-plus/test'

import { joinedPath, type LinkStatus, type Session } from '../../../src/tracking/account-link'
import { openJournal } from '../../../src/tracking/journal'
import { rewindSession } from '../../../src/tracking/rewind-session'
import { memoryStore } from './memory-store'

const fixture = async (scope: Session['scope'] = 'account') => {
  const store = memoryStore('one')
  const journal = await openJournal(store, { now: () => new Date(2025, 2, 1).getTime(), uuid: () => 'series' })
  await journal.save({ kind: 'catalogue', ids: ['anilist:1'], keys: [] }, { title: 'Private', progress: 1, type: 'TV' })
  const session: Session = { id: 'one', scope, uploaded: 0 }
  const status: LinkStatus = { signedIn: scope === 'account', where: scope, locked: false, waiting: false, held: 0, error: null }
  const disk = { session: async () => session }
  const list = vi.fn(async () => ({ ok: [{ path: joinedPath('one'), updatedAt: '2026' }] }))
  const unlocked = vi.fn(async () => true)
  const changed = vi.fn()
  const stop = vi.fn()
  let notify = () => {}
  const link = { status: () => status, onStatus: (fn: () => void) => { notify = fn; return stop } }
  const view = rewindSession({ journal, disk, link, cloud: { list, unlocked } }, changed)
  return { journal, store, session, status, list, unlocked, changed, stop, view, notify }
}

test('the local tracker reads a year without any cloud call or change to the journal', async () => {
  const { store, list, unlocked, view } = await fixture('device')
  const before = store.text()
  expect(await view.read()).toMatchObject({ state: 'ready', data: { year: 2025, records: [{ title: 'Private' }] } })
  expect(list).not.toHaveBeenCalled()
  expect(unlocked).not.toHaveBeenCalled()
  expect(store.text()).toBe(before)
})

test('unverified, locked, switched or mismatched lists never expose history', async () => {
  const { status, list, unlocked, view, session } = await fixture()
  status.locked = true
  expect(await view.read()).toEqual({ state: 'locked' })
  status.locked = false
  status.signedIn = null
  expect(await view.read()).toEqual({ state: 'unavailable' })
  status.signedIn = true
  list.mockResolvedValueOnce({ ok: [] })
  expect(await view.read()).toEqual({ state: 'unavailable' })
  unlocked.mockResolvedValueOnce(false)
  expect(await view.read()).toEqual({ state: 'locked' })
  session.id = 'different'
  expect(await view.read()).toEqual({ state: 'unavailable' })
})

test('a clear invalidates an open report, and the old revision fails even after delivery', async () => {
  const { journal, changed, view } = await fixture()
  const answer = await view.read()
  if (answer.state !== 'ready') throw Error('missing report')
  expect(view.current(answer.revision)).toBe(true)
  await journal.clearHistory()
  expect(changed).toHaveBeenCalledOnce()
  expect(view.current(answer.revision)).toBe(false)
  expect(await view.read(2025)).toMatchObject({ state: 'ready', data: { records: [] } })
  expect(journal.listEntries()).toHaveLength(1)
})

test.each(['clear', 'account', 'lock', 'close'])('a late ownership reply after %s is discarded', async reason => {
  const { journal, unlocked, view, status, notify, stop } = await fixture()
  const waiting = Promise.withResolvers<boolean>()
  unlocked.mockReturnValueOnce(waiting.promise)
  const report = view.read()
  await vi.waitFor(() => expect(unlocked).toHaveBeenCalled())
  if (reason === 'clear') await journal.clearHistory()
  if (reason === 'account') view.changed()
  if (reason === 'lock') { status.locked = true; notify() }
  if (reason === 'close') view.close()
  waiting.resolve(true)
  expect(await report).toEqual({ state: 'stale' })
  view.close()
  expect(stop).toHaveBeenCalledOnce()
})
