import type { AttachCookies, Frame } from '@fkn/lib'
import type { TrackerLinkStorage } from './account-trackers'

import { onChange } from '@fkn/lib/account'
import { availability, encryption, promises, readFileSealed } from '@fkn/lib/cloud/fs'

/** Direct account-pinned access. No device queue may replay a change under a different account. */
export const trackerLinkStorage = {
  cookies: 'synced',
  signedIn: frame => frame.flushCookies({ signedIn: true }),
  onChange, availability, encryption, readFileSealed,
  write: (path, value, ifUpdatedAt) => promises.writeFile(path, value, { ifUpdatedAt }),
} satisfies TrackerLinkStorage & {
  cookies: Extract<AttachCookies, 'synced'>
  /** Only a confirmed viewer in an inline tracker frame can trigger FKN's save choice. */
  signedIn: (frame: Pick<Frame, 'flushCookies'>) => Promise<void>
}
