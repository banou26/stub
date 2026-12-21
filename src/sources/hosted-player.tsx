import type { DelegatedTracks } from '@banou/media-player'
import type { Frame, RemoteVideoElement } from '@fkn/lib'
import type { ComponentChildren, FunctionComponent } from 'preact'
import type { PageVideo } from './frame-step-page'

import { MediaPlayer } from '@banou/media-player'
import { exposePlayer } from '@banou/media-player/remote'
import { useEffect, useMemo } from 'preact/hooks'
import { useIntl } from 'react-intl'

import { usePlayerAudio } from '../components/player/music-sample'
import LeftToRight from '../components/player/left-to-right'
import { useHostEpisodeNavigation } from '../embed-episode'
import { useHostFullscreen } from '../embed-fullscreen'
import { tellAutoplay } from '../embed-languages'
import { useHostSourceSwitch } from '../embed-source-switch'
import { useHostSubtitleControls } from '../embed-subtitles'
import { readAutoplay, watchAutoplay } from '../utils/autoplay'
import { rememberPlayerVolume } from '../utils/player-volume'
import { useSetting } from '../utils/use-setting'
import { usePageFrameStep } from './frame-steps'

type Props = {
  title?: string
  remote: RemoteVideoElement | null
  quality?: DelegatedTracks
  frame: Frame | null
  controls?: boolean
  overlay?: ComponentChildren
  /** The selector used by frame stepping after control of a provider's video passes to Stub. */
  video: PageVideo
  children?: ComponentChildren
}

/** Shared player for sources that can seek by setting currentTime directly. The same video backs the
 * visible controls and the watch page's playback link. A provider can keep its UI until it hands off. */
const HostedPlayer = ({ title, remote, quality, frame, video, controls, overlay, children }: Props) => {
  const { locale } = useIntl()
  const volume = useMemo(() => (remote ? rememberPlayerVolume(remote) : null), [remote])
  useEffect(() => volume?.hold(), [volume])
  useEffect(() => (volume ? exposePlayer(volume.served(volume.media)) : undefined), [volume])
  usePlayerAudio(frame, remote, video)
  const stepFrame = usePageFrameStep(frame, remote, video)
  const fullscreen = useHostFullscreen()
  const episodeNavigation = useHostEpisodeNavigation()
  const sourceSwitch = useHostSourceSwitch()
  const { tracks: externalSubtitles, browseSubtitles, selection: externalSubtitleSelection } = useHostSubtitleControls()
  const autoplayNext = useSetting(readAutoplay, watchAutoplay)

  return (
    // `media` is passed even as null: its presence is what makes the player drive a media it does not own
    <LeftToRight>
      <MediaPlayer
        media={volume?.media ?? null}
        title={title}
        controls={controls}
        overlay={overlay}
        externalSubtitles={externalSubtitles}
        browseSubtitles={browseSubtitles}
        externalSubtitleSelection={externalSubtitleSelection}
        quality={quality}
        stepFrame={stepFrame}
        fullscreen={fullscreen}
        episodeNavigation={episodeNavigation}
        sourceSwitch={sourceSwitch}
        language={locale}
        autoplayNext={autoplayNext}
        onAutoplayNextChange={tellAutoplay}
      >
        {children}
      </MediaPlayer>
    </LeftToRight>
  )
}

export default HostedPlayer as FunctionComponent<Props>
