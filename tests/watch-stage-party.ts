import type { Room } from '../src/party/store'

import { createPartyStore } from '../src/party/store'

export { partyLink } from '../src/party/invite'

// Connect two stage tabs through the real party store without opening an external room.
const invite = 'Qm9yZWQtYnV0LWhhcHB5LWV2ZXJ5LWRheS1vay1va2F.https://stage.test/1b4e28ba2fa111d2883f0016'
const enter = (self: string) => {
  const channel = new BroadcastChannel(invite)
  let seq = 0
  return {
    invite,
    owner: 'host',
    self: { id: self, maxMessageBytes: 262_144, permissions: { send: true, receive: true, remove: false, block: false } },
    members: async () => [{ id: self }],
    on: async (listener: (event: unknown) => void) => {
      channel.onmessage = event => listener(event.data)
      if (self !== 'host') channel.postMessage({ type: 'joined', member: { id: self } })
      return () => { channel.onmessage = null }
    },
    send: async (text: string) => {
      channel.postMessage({ type: 'message', message: { seq: ++seq, from: self, at: Date.now(), text } })
    },
    leave: async () => {
      channel.postMessage({ type: 'left', id: self })
      channel.close()
    },
    closed: new Promise(() => {}),
  } as unknown as Room
}

export const party = createPartyStore({
  available: async () => true,
  create: async () => enter('host'),
  join: async value => {
    if (value !== invite) throw new Error('Unexpected invite')
    return enter('guest')
  },
})
party.subscribe(state => { document.body.dataset.party = state.status === 'active' ? state.role : state.status })
