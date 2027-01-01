import type { ComponentProps } from 'preact'
import type { MediaType } from '../../../generated/graphql'
import type { MediaPreview } from '../../../components/media-preview'
import type { Face } from './card-motion'

import { useEffect, useState } from 'preact/hooks'
import { kindLabel } from '../../../components/kind-tag'
import ShareButton from '../../../components/share-button'
import YoutubeMinimalPlayer from '../../../components/yt-minimal-player'
import { joinFacts } from '../../../i18n'
import { useCoverUrl } from '../../../utils/use-cover-url'
import { useMediaQuery } from '../../../utils/use-media-query'
import { bookCategoryOf } from '../../../worker/graph/plugins/origins'
import { getRoutePath, Route } from '../../path'
import { bookCount, episodesLabel } from '../../title/facts'

type Media = ComponentProps<typeof MediaPreview>['media'] & { banners?: { url: string }[] }

export const MotionFace = ({ media, face }: { media: Media, face: Face }) => {
  const title = media.titles[0]?.title
  const book = !!bookCategoryOf(media.type)
  const work = { ...media, type: media.type as MediaType | null | undefined }
  const facts = joinFacts([book ? bookCount(work) : episodesLabel(work), kindLabel(media)])
  const banner = useCoverUrl(media.banners, media)
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)')
  const [watch, setWatch] = useState(false)
  const [failed, setFailed] = useState<string[]>([])
  const trailer = !book && !reduced ? media.trailers.find(t => t.url && !failed.includes(t.uri)) : undefined

  // Skimming past a poster never starts a player. Keep its art until the muted trailer is playing.
  useEffect(() => {
    const settled = setTimeout(() => setWatch(true), 420)
    return () => clearTimeout(settled)
  }, [])
  return <>
    {face.motion === 'split' && <div className="motion-spine" style={{ backgroundImage: face.cover }}/>}
    <div className="motion-face">
      <div className="motion-art" style={{ backgroundImage: banner ? `url("${banner}")` : face.cover }}>
        {watch && trailer?.url && <YoutubeMinimalPlayer key={trailer.uri} volume={0} waitForPlayback
          url={trailer.url} onError={() => setFailed(list => [...list, trailer.uri])}/>}
      </div>
      <div className="motion-copy">
        <bdi>{title}</bdi>
        <div className="meta">{facts}</div>
        <div className="synopsis">{media.shortDescriptions[0]?.shortDescription}</div>
      </div>
      <ShareButton className="share" path={getRoutePath(Route.TITLE, { uri: media.uri, name: title })} title={title}/>
    </div>
  </>
}
