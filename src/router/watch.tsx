import { css } from '@emotion/react'
import { useEffect, useState } from 'react'
import { fetch } from '@mfkn/fkn-lib'
import FKNMediaPlayer from 'fkn-media-player'
import { from, of } from 'rxjs'

import { getTitle } from '../../../../scannarr/src'
import { cachedDelayedFetch } from '../utils/fetch'
import { useObservable } from 'src/utils/use-observable'


const style = css`
  display: grid;
  height: 100%;
  overflow: hidden;
  .player {
    /* width: 100%; */
  }
`

export default ({ uri, titleUri, sourceUri }: { uri: string, titleUri: string, sourceUri: string }) => {
  const firstUri = uri.split(',')?.at(0)!
  // const { data: { title } = {} } = useQuery<GetTitle>(GET_TITLE, { variables: { uri: firstUri } })
  // const firstEpisodeUri = title?.episodes.at(0)?.uri
  // const { loading: episodeLoading, data: { episode } = {} } = useQuery<GetEpisode>(GET_EPISODE, { variables: { uri: episodeUri ?? firstEpisodeUri, title }, skip: !firstEpisodeUri || !title })
  const { value: title } = useObservable(() =>
    sourceUri
      ? from(getTitle({ uri: sourceUri }, { fetch: cachedDelayedFetch }))
      : of(undefined),
    [uri]
  )
  console.log('title', title)

  const [size, setSize] = useState<number>()
  const [stream, setStream] = useState<ReadableStream<Uint8Array>>()

  return (
    <div css={style}>
      <FKNMediaPlayer id={mediaId} size={size} stream={stream}/>
    </div>
  )
}
