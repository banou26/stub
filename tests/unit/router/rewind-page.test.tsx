import { button, mount, unmount, withIntl } from '../components/dom'
import type { YearAnswer } from '../../../src/tracking/rewind-session'

import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { act } from 'preact/test-utils'
import { Router } from 'wouter'
import { memoryLocation } from 'wouter/memory-location'

const fake = vi.hoisted(() => ({
  read: vi.fn<() => Promise<YearAnswer>>(),
  close: vi.fn(async () => {}),
  check: vi.fn(async () => {}),
  current: vi.fn(async () => true),
  unlock: vi.fn(async () => true),
  changed: () => {},
  invalidate: async () => {},
  refuses: undefined as Error | undefined,
}))

vi.mock('lucide-react', () => ({ ChevronLeft: () => null }))
vi.mock('../../../src/router/rewind/view', () => ({
  RewindView: ({ data }: { data: { year: number } }) => <div>{data.year}</div>,
}))
vi.mock('../../../src/worker', () => ({
  trackerCheck: fake.check,
  openRewind: async (notify: () => Promise<void>) => {
    if (fake.refuses) throw fake.refuses
    fake.invalidate = notify
    return { read: fake.read, current: fake.current, close: fake.close }
  },
}))
vi.mock('../../../src/tracking/fkn-cloud-live', () => ({
  unlockTracker: fake.unlock,
  onTrackerAccountChange: async (fn: () => void) => { fake.changed = fn; return () => {} },
}))

const { default: RewindPage } = await import('../../../src/router/rewind')
const { saidError } = await import('../../../src/i18n/said')
const { STORAGE_UNAVAILABLE } = await import('../../../src/sources/stub/storage-resolvers')
let root: HTMLElement
const show = async () => {
  const { hook } = memoryLocation({ path: '/rewind' })
  await act(async () => { root = mount(withIntl(<Router hook={hook}><RewindPage/></Router>)) })
}
const display = async () => {
  await show()
  await vi.waitFor(() => expect(fake.read).toHaveBeenCalled())
  await act(async () => {})
}
const answer = (year: number): YearAnswer => ({ state: 'ready', revision: 1, data: { year, years: [year], records: [] } })
beforeEach(() => {
  vi.clearAllMocks()
  fake.refuses = undefined
  fake.read.mockReset()
  fake.read.mockResolvedValue(answer(2026))
})
afterEach(() => { unmount(root) })

test('a late selected year cannot replace the next account', async () => {
  const pending = Promise.withResolvers<YearAnswer>()
  fake.read.mockReturnValueOnce(pending.promise)
  await display()
  await act(async () => { fake.changed() })
  await vi.waitFor(() => expect(root.textContent).toContain('2026'))
  await act(async () => { pending.resolve(answer(2022)) })
  expect(root.textContent).not.toContain('2022')
  await vi.waitFor(() => expect(root.textContent).toContain('2026'))
})

test('a clear while the revision is checked hides the old data even if the reply was already delivered', async () => {
  const pending = Promise.withResolvers<boolean>()
  fake.current.mockReturnValueOnce(pending.promise)
  fake.read.mockResolvedValueOnce(answer(2021))
  await display()
  await act(async () => { await fake.invalidate() })
  await act(async () => { pending.resolve(true) })
  await vi.waitFor(() => expect(root.textContent).toContain('2026'))
  expect(root.textContent).not.toContain('2021')
})

test('locking hides the report and the explicit unlock refreshes it', async () => {
  await display()
  await vi.waitFor(() => expect(root.textContent).toContain('2026'))
  fake.read.mockResolvedValueOnce({ state: 'locked' })
  await act(async () => { await fake.invalidate() })
  expect(root.textContent).not.toContain('2026')
  expect(fake.unlock).not.toHaveBeenCalled()
  await act(async () => { button(root, 'Unlock')!.click() })
  expect(fake.unlock).toHaveBeenCalledOnce()
  await vi.waitFor(() => expect(fake.check).toHaveBeenCalledOnce())
  await vi.waitFor(() => expect(root.textContent).toContain('2026'))
})

test('a failed read has a retry, not an empty year', async () => {
  fake.read.mockRejectedValueOnce(new Error('test'))
  await display()
  expect(root.textContent).toContain('Could not load history')
  await act(async () => { button(root, 'Retry')!.click() })
  await vi.waitFor(() => expect(root.textContent).toContain('2026'))
})

test('a private window is told to use a regular tab, and another failure to start keeps its own words', async () => {
  fake.refuses = saidError(STORAGE_UNAVAILABLE)
  await show()
  await vi.waitFor(() => expect(root.querySelector('.state p')?.textContent).toBe('Storage unavailable. Try a regular tab.'))
  fake.refuses = new Error('Failed to fetch')
  await act(async () => { button(root, 'Retry')!.click() })
  await vi.waitFor(() => expect(root.querySelector('.state p')?.textContent).toBe('Could not load history'))
})
