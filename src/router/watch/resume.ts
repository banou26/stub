import type { ProgressLink } from '../../party/bridge'

import { useEffect, useRef } from 'preact/hooks'

import { episodeKeys, newestPosition, positions, readPositions, RESUME_FROM, savePosition, WATCH_POSITIONS_KEY, type PositionsKey } from '../../utils/watch-positions'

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
 * on one screen, or at its end, is not kept finished before the viewer reads in it.
 */
export const useResume = (
  link: ProgressLink | undefined,
  sourceUri: string | undefined,
  uris: readonly string[],
  guest: boolean,
  start?: number,
  key: PositionsKey = WATCH_POSITIONS_KEY,
  fromPlay = false,
) => {
  const latest = useRef({ uris, guest, start })
  latest.current = { uris, guest, start }

  useEffect(() => {
    if (!link || !sourceUri) return
    let asked = false
    let last: number | undefined
    let paused = false
    let played = !fromPlay
    const hidden = () => { if (document.visibilityState === 'hidden') positions.flush() }
    document.addEventListener('visibilitychange', hidden)
    const stop = link.onReport(state => {
      const duration = link.duration?.()
      const { uris, guest, start } = latest.current
      if (!asked && duration !== 0) {
        const time = start ?? newestPosition(uris, readPositions(key))?.[1]
        const movedBack = last !== undefined && state.time < last - 1
        if (guest || (start === undefined && (state.time >= RESUME_FROM || movedBack))) asked = true
        else if (time !== undefined) {
          asked = true
          if (!duration || time < duration) link.seek(time)
        }
      }
      const ended = link.ended?.()
      played ||= !state.paused
      // a player that did not move reports again on a party starting or ending and on a rate change,
      // and a new saved time there would put an older place over another device's newer one
      if (played && (state.time !== last || ended)) savePosition(sourceUri, { time: state.time, duration, ended }, episodeKeys(uris, sourceUri), key)
      if (state.paused && !paused) positions.flush()
      last = state.time
      paused = state.paused
    })
    return () => {
      stop()
      document.removeEventListener('visibilitychange', hidden)
      positions.flush()
    }
  }, [link, sourceUri, key, fromPlay])
}
