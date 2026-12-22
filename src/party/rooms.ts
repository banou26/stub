import type { RoomLike, RoomsApi, SocialApi } from '@banou/watch-together'
import type { Room, RoomsApi as StubRooms, SocialPresenceApi } from './store'

import { decodePartyMessage, PARTY_PROTOCOL } from './protocol'

export const STUB_FEATURE = 'stub'

/**
 * Tabs open before the library upgrade still read version 1. The same message goes
 * out once, with both version fields where the two formats overlap. Only the new
 * frames for leadership and RPC need a peer running the shared library.
 */
const write = (text: string) => {
  const message = JSON.parse(text)
  if (message.t === 'f' && message.f === STUB_FEATURE && typeof message.d === 'string') return message.d
  switch (message.t) {
    case 'name':
    case 'social':
    case 'ping': return JSON.stringify({ v: PARTY_PROTOCOL, ...message })
    case 'pong': return JSON.stringify({ v: PARTY_PROTOCOL, ...message, host: message.leader })
    default: return text
  }
}

const read = (text: string) => {
  const message = decodePartyMessage(text)
  if (!message) return text
  switch (message.t) {
    case 'name':
    case 'social':
    case 'ping': return JSON.stringify({ wt: 1, ...message })
    case 'pong': return JSON.stringify({ wt: 1, ...message, leader: message.host })
    default: return JSON.stringify({ wt: 1, t: 'f', f: STUB_FEATURE, d: text })
  }
}

type StubRoom = RoomLike & { original: Room }

const listen = (room: Room, listener: Parameters<RoomLike['on']>[0]) => {
  const member = room.self.id
  return room.on(event => {
    // The room's owner can change after a break. An invitation and personal
    // controls cannot follow a different participant on this device.
    if (room.self.id !== member) {
      if (event.type === 'rejoined') void room.leave().catch(() => {})
      return
    }
    listener(event.type === 'message'
      ? { ...event, message: { ...event.message, text: read(event.message.text) } }
      : event)
  })
}

const bridge = (room: Room): StubRoom => ({
  original: room,
  id: room.id,
  invite: room.invite,
  // A reconnect can replace both values on the same room object.
  get self () { return room.self },
  get owner () { return room.owner },
  members: () => room.members(),
  send: text => room.send(write(text)),
  remove: id => room.remove(id),
  block: id => room.block(id),
  grant: (id, permission) => room.grant(id, permission),
  on: listener => listen(room, listener),
  leave: () => room.leave(),
  closed: room.closed,
})

export const partyRooms = (rooms: StubRooms): RoomsApi => ({
  create: async () => bridge(await rooms.create()),
  join: async invite => bridge(await rooms.join(invite)),
})

/** Social uses the original FKN room, with the same framing as the party. */
export const partySocial = (social: SocialPresenceApi): SocialApi => ({
  presence: (room: StubRoom, wire) => social.presence(room.original, {
    wrap: frame => write(wire.wrap(frame)),
    unwrap: text => wire.unwrap(read(text)),
  }),
})
