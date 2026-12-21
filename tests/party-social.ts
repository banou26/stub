import type { Want } from '@banou/social'

import { connect as open, SPEC_SOCIAL_KEY } from './fake-social'
export { install, onConnect } from './fake-social'

/** A Social package where the test viewer approves friends. The actual client delivers the roster and picture. */
export const connect = async () => {
  const link = await open()
  let update: ((people: unknown) => void) | undefined
  return {
    ...link,
    remote: {
      ...link.remote,
      presence: async ({ onPeople }: { onPeople: typeof update }) => {
        update = onPeople
        return link.remote.presence()
      },
      ask: async (want: Want & { friends?: true }) => {
        if (!want.friends) return link.remote.ask(want)
        const granted = { ...await link.remote.access(), friends: true }
        localStorage.setItem(SPEC_SOCIAL_KEY, JSON.stringify(granted))
        const image = '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><circle cx="4" cy="4" r="4" fill="blue"/></svg>'
        update?.({
          people: [{ memberId: 'ann', name: 'alexandra', displayName: 'Lex', picture: 'avatar', friend: true }],
          pictures: { avatar: new Blob([image], { type: 'image/svg+xml' }) },
        })
        return granted
      },
    },
  }
}
