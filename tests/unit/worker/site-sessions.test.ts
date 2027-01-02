import { expect, test, vi } from 'vite-plus/test'

import type { SiteSessionResolvers } from '../../../src/tracking/site-session'

const watch = vi.hoisted(() => vi.fn<SiteSessionResolvers['watch']>())
vi.mock('osra', () => ({ expose: async () => ({ watch }) }))

import { siteSession, trackerListScope } from '../../../src/worker/site-sessions'

test('a list refresh only reaches interested subscribers and cannot retire a title or write', async () => {
  const session = siteSession('anilist')
  const changed = vi.fn()
  const refresh = vi.fn()
  const title = vi.fn()
  const stopList = session.onChange(changed, refresh)
  const stopTitle = session.onChange(title)
  await vi.waitFor(() => expect(watch).toHaveBeenCalledOnce())
  const send = watch.mock.calls[0]![1]
  const linked = watch.mock.calls[0]![2]!
  const scope = new AbortController()
  linked(scope.signal)
  expect(trackerListScope('anilist')).toBe(scope.signal)
  send('refresh')
  expect(refresh).toHaveBeenCalledOnce()
  expect(changed).not.toHaveBeenCalled()
  expect(title).not.toHaveBeenCalled()
  send()
  expect(changed).toHaveBeenCalledOnce()
  expect(title).toHaveBeenCalledOnce()
  stopList()
  send('refresh')
  send()
  expect(refresh).toHaveBeenCalledOnce()
  expect(changed).toHaveBeenCalledOnce()
  expect(title).toHaveBeenCalledTimes(2)
  stopTitle()
  linked()
  expect(trackerListScope('anilist')).toBeUndefined()
})
