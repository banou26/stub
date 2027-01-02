import type { ProgressLink } from '../../party/bridge'

import { useEffect, useLayoutEffect, useRef } from 'preact/hooks'

import { episodeKeys, newestPosition, positions, readPositions, RESUME_FROM, savePosition, WATCH_POSITIONS_KEY, type PositionsKey } from '../../utils/watch-positions'
import type { WatchVideo } from '../../utils/watch-cards'

// the address key a scene search's link starts the player at, in whole seconds
const START_PARAM = 't'

/** A watch page's address that starts its player at `seconds`. */
export const watchFrom = (path: string, seconds: number) => `${path}?${START_PARAM}=${Math.max(0, Math.floor(seconds))}`

/** The second the address asks the player to start at, from a query string without its `?`. */
export const startOf = (search: string): number | undefined => {
  const raw = new URLSearchParams(search).get(START_PARAM)
  return raw && /^\d+$/.test(raw) ? Number(raw) : undefined
}

/**
 * Keeps where the player of `sourceUri` stopped on each of its reports (utils/watch-positions.ts), under
 * the source and the episode's `episodeKeys`, and once per player seeks it to `start` when the address
 * names one (`startOf`), or else to the newest point kept for any of `uris`, the episode's sources. It
 * looks on each report with a length until it finds one, since a source of the episode can answer after
 * the player started, and gives up once the player is RESUME_FROM seconds in, a site that resumed by
 * itself or a viewer who played on, or once it moved back, a viewer who went there. Never for a party
 * `guest`, who follows the host. A report where the player did not move keeps nothing. The points reach
 * the FKN account at their pace while playing, and at once at a pause, when the page is hidden and when
 * the player goes. They are kept in, and found in, the store's `key`, the episodes' unless given. `link`
 * may be the reader's (src/router/read/progress.ts) too, every time then in thousandths of the chapter.
 * With `fromPlay`, nothing is kept before the link's first report that is not paused, so a chapter opened
 * on one screen, or at its end, is not kept finished before the viewer reads in it. A chapter can
 * be on screen before the list names its other copies. Look again when they arrive, only while
 * the reader has not scrolled, even if their first scroll has yet to report.
 */
export const useResume = (
  link: (ProgressLink & { scrolled?: () => number | undefined }) | undefined,
  sourceUri: string | undefined,
  uris: readonly string[],
  guest: boolean,
  start?: number,
  target: PositionsKey | { uri: string, video: WatchVideo } = WATCH_POSITIONS_KEY,
  fromPlay = false,
) => {
  const key = typeof target === 'string' ? target : WATCH_POSITIONS_KEY
  const resuming = useRef(false)
  const onCopies = useRef<(() => void) | undefined>(undefined)
  const latest = useRef({ uris, guest, start, target })
  latest.current = { uris, guest, start, target }

  // A final frame message can arrive after the route changes but before passive
  // cleanup. Retire the old writer before the next screen can clear or resume a point.
  useLayoutEffect(() => {
    resuming.current = false
    if (!link || !sourceUri) return
    let pending: { from: number, to: number } | undefined
    let asked = false
    let last: number | undefined
    let paused = false
    let played = !fromPlay
    const hidden = () => { if (document.visibilityState === 'hidden') positions.flush() }
    document.addEventListener('visibilitychange', hidden)
    const resume = (at: number, duration?: number) => {
      if (asked || duration === 0) return
      const { uris, guest, start } = latest.current
      const movedBack = last !== undefined && at < last - 1
      if (guest || (start === undefined && (at >= RESUME_FROM || movedBack || link.scrolled?.() !== undefined))) {
        asked = true
        return
      }
      const time = start ?? newestPosition(uris, readPositions(key))?.[1]
      if (time === undefined) return
      asked = true
      if (!duration || time < duration) {
        // Every listener receives the same report. Keep an old recap at zero from overriding this seek.
        pending = { from: at, to: time }
        resuming.current = true
        link.seek(time)
      }
    }
    // Unlike a player, a still chapter sends no more reports. Do not manufacture a playback
    // event to look for a bookmark: it could save a place or count the chapter.
    if (link.scrolled) onCopies.current = () => {
      if (last !== undefined && !played) resume(last, link.duration?.())
    }
    const stop = link.onReport(state => {
      const duration = link.duration?.()
      const { uris } = latest.current
      if (pending && (pending.from <= pending.to ? state.time >= pending.to - 1 : state.time <= pending.to + 1)) {
        pending = undefined
        resuming.current = false
      }
      resume(state.time, duration)
      const ended = link.ended?.()
      played ||= !state.paused
      // a player that did not move reports again on a party starting or ending and on a rate change,
      // and a new saved time there would put an older place over another device's newer one
      if (played && (state.time !== last || ended)) {
        const { target } = latest.current
        savePosition(sourceUri, { time: state.time, duration, ended }, episodeKeys(uris, sourceUri), key,
          typeof target === 'string' ? undefined : target)
      }
      if (state.paused && !paused) positions.flush()
      last = state.time
      paused = state.paused
    })
    return () => {
      onCopies.current = undefined
      stop()
      document.removeEventListener('visibilitychange', hidden)
      positions.flush()
    }
  }, [link, sourceUri, key, fromPlay])

  const copies = link?.scrolled && uris.join('\n')
  useEffect(() => { onCopies.current?.() }, [copies])
  return resuming
}
