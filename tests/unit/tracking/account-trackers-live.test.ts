import { expect, test, vi } from 'vite-plus/test'

import { trackerLinkStorage } from '../../../src/tracking/account-trackers-live'

test('the tracker window and session frame use FKN saved sign-ins and confirm only that frame', async () => {
  const flushCookies = vi.fn(async () => {})
  expect(trackerLinkStorage.cookies).toBe('synced')
  await trackerLinkStorage.signedIn({ flushCookies })
  expect(flushCookies).toHaveBeenCalledExactlyOnceWith({ signedIn: true })
})
