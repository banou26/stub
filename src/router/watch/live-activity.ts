import type { PlaybackLink } from '../../party/bridge'
import type { PostedTitle } from '../../social/choices'
import type { WatchingKind, WatchingMeta } from '../../social/live-activity'

import { useEffect, useRef } from 'preact/hooks'

import { social } from '../../social'
import { activityOrigin } from '../../social/activity'
import { isPosted, readSocialChoices, watchSocialChoices } from '../../social/choices'
import { createLiveActivitySession } from '../../social/live-activity'
import { useSetting } from '../../utils/use-setting'

/**
 * Reports what the viewer is watching on `link`, or reading with `kind` reading, to Social's live activity hub (which
 * forwards to Discord Rich Presence when enabled on Social) without forcing Social installation, clearing when
 * the player unmounts, switches source, or finishes playback. Nothing about the title is shared unless the viewer's
 * Post to Social choices would post a watch of it, or a read (`isPosted`), and a choice that keeps it out clears it at
 * once.
 */
export const useWatchLiveActivity = (
  link: Pick<PlaybackLink, 'onReport' | 'duration' | 'ended'> | undefined,
  sourceUri: string | undefined,
  title: WatchingMeta & PostedTitle,
  kind: WatchingKind = 'watching',
) => {
  const shared = isPosted(useSetting(readSocialChoices, watchSocialChoices), kind === 'reading' ? 'read' : 'watched', title)
  const meta = shared ? title : undefined
  const latestMeta = useRef(meta)
  latestMeta.current = meta
  const sessionRef = useRef<ReturnType<typeof createLiveActivitySession>>(undefined)

  useEffect(() => {
    sessionRef.current?.updateMeta(meta)
  }, [shared, title.uri, title.title, title.episodeName, title.singleFilm, title.cover, title.thumbnail, title.pausedLabel, title.buttonLabel])

  useEffect(() => {
    if (!link || !sourceUri) return
    const session = createLiveActivitySession(social, { origin: () => activityOrigin(), kind })
    sessionRef.current = session
    session.updateMeta(latestMeta.current)

    const onVisible = () => {
      if (document.visibilityState !== 'hidden') session.refreshPermission()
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
  }, [link, sourceUri, kind])
}
