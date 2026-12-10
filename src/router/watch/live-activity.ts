import type { PlaybackLink } from '../../party/bridge'
import type { WatchingMeta } from '../../social'

import { useEffect, useRef } from 'preact/hooks'

import { createLiveActivitySession, social } from '../../social'
import { activityOrigin } from '../../social/activity'

/**
 * Reports what the viewer is watching on `link` to Social's live activity hub (which forwards to
 * Discord Rich Presence when enabled on Social) without forcing Social installation, clearing when
 * the player unmounts, switches source, or finishes playback.
 */
export const useWatchLiveActivity = (
  link: PlaybackLink | undefined,
  sourceUri: string | undefined,
  meta: WatchingMeta,
) => {
  const latestMeta = useRef(meta)
  latestMeta.current = meta
  const sessionRef = useRef<ReturnType<typeof createLiveActivitySession>>(undefined)

  useEffect(() => {
    sessionRef.current?.updateMeta(meta)
  }, [meta.uri, meta.title, meta.episodeName, meta.singleFilm, meta.cover, meta.thumbnail, meta.pausedLabel, meta.buttonLabel])

  useEffect(() => {
    if (!link || !sourceUri) return
    const session = createLiveActivitySession(social, { origin: () => activityOrigin() })
    sessionRef.current = session
    session.updateMeta(latestMeta.current)

    const onVisible = () => {
      if (document.visibilityState !== 'hidden') void session.refreshPermission()
    }
    document.addEventListener('visibilitychange', onVisible)

    const stop = link.onReport(state => {
      session.report({
        paused: state.paused,
        time: state.time,
        rate: state.rate,
        duration: link.duration?.(),
        ended: link.ended?.(),
      })
    })

    return () => {
      stop()
      document.removeEventListener('visibilitychange', onVisible)
      session.dispose()
      if (sessionRef.current === session) sessionRef.current = undefined
    }
  }, [link, sourceUri])
}
