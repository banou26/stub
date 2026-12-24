// Where the stub tracker's list stands on this device, served to the page over the link it is handed,
// so a test can hand it one over fakes. ./tracker.ts hands it this device's.

import type { Resolvers, StubTrackerStorage } from '../../generated/schema/types.generated'
import type { AccountLink, LinkStatus } from '../../tracking/account-link'

import { forPage, type Said } from '../../i18n/said'
import { changes } from '../../tracking/collect'

export const STORAGE_UNAVAILABLE = forPage.formatMessage({ id: 'Storage unavailable. Try a regular tab.', defaultMessage: 'Storage unavailable. Try a regular tab.' })

const unavailable: StubTrackerStorage = {
  location: 'DEVICE', signedIn: null, locked: false, waiting: false, held: 0, error: STORAGE_UNAVAILABLE,
}

const storageOf = (status: LinkStatus, error?: Said): StubTrackerStorage => ({
  location: status.where === 'account' ? 'ACCOUNT' : 'DEVICE',
  signedIn: status.signedIn,
  locked: status.locked,
  waiting: status.waiting,
  held: status.held,
  error: error ?? status.error,
})

export const stubStorageResolvers = (link: () => Promise<AccountLink | undefined>) => ({
  Subscription: {
    stubTrackerStorage: {
      subscribe: async function* (_parent: unknown, _args: unknown, ctx: { request: { signal: AbortSignal } }) {
        const current = await link()
        if (!current) {
          yield { stubTrackerStorage: unavailable }
          return
        }
        yield { stubTrackerStorage: storageOf(current.status()) }
        for await (const _ of changes(current.onStatus, { signal: ctx.request.signal })) {
          yield { stubTrackerStorage: storageOf(current.status()) }
        }
      }
    }
  },
  Mutation: {
    addHeldStubEntries: async (): Promise<StubTrackerStorage> => {
      const current = await link()
      if (!current) return unavailable
      const refused = await current.addHeld()
      return storageOf(current.status(), refused)
    },
  },
}) satisfies Resolvers
