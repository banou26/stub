import type { PartyMessage } from './protocol'
import type { PartyMessageMeta, PartyState } from './store'

import { useEffect, useState } from 'preact/hooks'

import { useSetting } from '../utils/use-setting'
import { party } from './index'

/** Track the room even when its initial member count arrives between mount and subscription. */
export const useParty = (): PartyState => useSetting(party.getState, party.subscribe)

/** Increments whenever verified Social room presence changes (names, avatars, friend badges). */
export const usePartyPresence = (): number => {
  const [tick, setTick] = useState(0)
  useEffect(() => party.onPresence(() => setTick(value => value + 1)), [])
  return tick
}

/**
 * What the host said, for a guest to act on.
 *
 * The listener is read through a ref on every message rather than re-subscribed on every render, so
 * a component can hand in a closure over its latest props without the subscription churning.
 */
export const usePartyMessages = (listener: (message: PartyMessage, meta: PartyMessageMeta) => void) => {
  const [latest] = useState(() => ({ current: listener }))
  latest.current = listener
  useEffect(() => party.onMessage((message, meta) => latest.current(message, meta)), [])
}
