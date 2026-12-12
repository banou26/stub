import type { Participant, Person } from '../../../src/social'
import type { SocialPresenceApi } from '../../../src/party/store'

/**
 * Who Social proves in a party's room, as a test sets it: `prove` gives a member a person, or none with null, and tells
 * every presence's listeners. `made` holds each presence the store asked for, with the room and the wire it was handed,
 * and whether the store ended it.
 */
export const fakePresence = () => {
  const people = new Map<string, Person>()
  const listeners = new Set<() => void>()
  const made: { room: Parameters<SocialPresenceApi['presence']>[0], wire: Parameters<SocialPresenceApi['presence']>[1], ended: boolean }[] = []
  const social: SocialPresenceApi = {
    presence: (room, wire) => {
      const one = { room, wire, ended: false }
      made.push(one)
      const of = (memberId: string): Participant => ({ memberId, self: memberId === room.self.id, person: people.get(memberId) ?? null })
      return {
        of,
        list: () => [...people.keys()].sort().map(of),
        on: listener => {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        end: () => { one.ended = true },
      }
    },
  }
  return {
    social,
    made,
    prove: (memberId: string, person: Partial<Person> | null) => {
      if (person) people.set(memberId, { name: memberId, displayName: memberId, friend: false, picture: '', ...person })
      else people.delete(memberId)
      for (const listener of listeners) listener()
    },
  }
}
