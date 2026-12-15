import type { PartyMessage } from './protocol'
import type { HeardStatus } from './store'

import { toLocalTime } from './clock'
import { expectedTime } from './playback'
import { shownStatus } from './status'
import { STATUS_HEARTBEAT_MS } from './store'

/** The host's playback report in the same local timebase as a follower's status. */
export const hostPosition = (message: Extract<PartyMessage, { t: 'state' | 'playback' }>, path: string, offset: number | undefined, now: number): HeardStatus | undefined => {
  if (!message.s) return
  const state = message.s
  const time = expectedTime({ ...state, at: toLocalTime(state.at, offset ?? 0) }, now, offset !== undefined)
  return { status: { s: 'ready', path, time, rate: state.paused ? 0 : state.rate }, at: now }
}

type Marker = { id: string, time: number }

/** The peer times that belong on this seek bar. Expire positions after two missed room heartbeats. */
export const partyMarkers = (heard: ReadonlyMap<string, HeardStatus>, path: string, duration: number, now: number): Marker[] => {
  if (!Number.isFinite(duration) || duration <= 0) return []
  const markers: Marker[] = []
  for (const [id, { at, status }] of heard) {
    const age = now - at
    if (age > 2 * STATUS_HEARTBEAT_MS) continue
    const { time } = shownStatus(status, age, path)
    if (time !== undefined && Number.isFinite(time) && time >= 0) markers.push({ id, time: Math.min(time, duration) })
  }
  return markers
}

/** Combine markers that would share a hit target, keeping every member's name and time available. */
export const groupMarkers = (markers: readonly Marker[], duration: number, width: number) => {
  const groups: { left: number, members: Marker[] }[] = []
  if (width < 32 || !Number.isFinite(duration) || duration <= 0) return groups
  for (const marker of [...markers].sort((a, b) => a.time - b.time)) {
    const left = Math.max(16, Math.min(width - 16, marker.time / duration * width))
    const last = groups.at(-1)
    if (last && left - last.left < 32) last.members.push(marker)
    else groups.push({ left, members: [marker] })
  }
  return groups
}
