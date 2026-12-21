import type { PlaybackLink } from '../../party/bridge'
import type { PostedTitle } from '../../social/choices'
import type { WatchingKind, WatchingMeta } from '../../social/live-activity'

import { useLayoutEffect, useRef } from 'preact/hooks'

import { party } from '../../party'
import { social } from '../../social'
import { activityOrigin } from '../../social/activity'
import { isPosted, readDiscordParty, readSocialChoices, watchDiscordParty, watchSocialChoices } from '../../social/choices'
import { createLiveActivitySession } from '../../social/live-activity'
import { useSetting } from '../../utils/use-setting'

/**
 * Shows what the viewer is watching on `link`, or reading with `kind` reading, as Social's live activity (which Social
 * shows on Discord when connected there), in one session per player that never installs Social, cleared when playback
 * finishes and ended when the player unmounts or switches source. Nothing about the title is shared unless the
 * viewer's Post to Social choices would post a watch of it, or a read (`isPosted`), and a choice that keeps it out
 * clears it at once.
 */
export const useWatchLiveActivity = (
  link: Pick<PlaybackLink, 'onReport' | 'duration' | 'ended'> | undefined,
  sourceUri: string | undefined,
  title: WatchingMeta & PostedTitle,
  kind: WatchingKind = 'watching',
) => {
  const shared = isPosted(useSetting(readSocialChoices, watchSocialChoices), kind === 'reading' ? 'read' : 'watched', title)
  const discordParty = useSetting(readDiscordParty, watchDiscordParty)
  const meta = shared ? { ...title, discordParty } : undefined
  const sessionRef = useRef<ReturnType<typeof createLiveActivitySession>>(undefined)

  // Release the room before the router's party sync can announce the page after this video.
  useLayoutEffect(() => {
    if (!link || !sourceUri) return
    const session = createLiveActivitySession(social, { origin: () => activityOrigin(), kind, party })
    sessionRef.current = session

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
      session.dispose()
      if (sessionRef.current === session) sessionRef.current = undefined
    }
  }, [link, sourceUri, kind])

  useLayoutEffect(() => {
    sessionRef.current?.updateMeta(meta)
  }, [link, sourceUri, kind, shared, discordParty, title.watchPath, title.uri, title.title, title.episodeName, title.singleFilm, title.cover, title.thumbnail, title.pausedLabel, title.buttonLabel, title.joinLabel])
}
