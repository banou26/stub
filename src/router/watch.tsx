import { css } from '@emotion/react'
import { useEffect, useState } from 'react'
import { useQuery } from '@apollo/client'
import { fetch } from '@mfkn/fkn-lib'
import FKNMediaPlayer from 'fkn-media-player'

import { GET_TITLE, GET_EPISODE, GetTitle, GetEpisode } from '../apollo'


const style = css`
  display: grid;
  height: 100%;
  overflow: hidden;
  .player {
    /* width: 100%; */
  }
`

export default ({ uri, episodeUri, source }: { uri: string, episodeUri: string, source: string }) => {
  const firstUri = uri.split(',')?.at(0)!
  const { data: { title } = {} } = useQuery<GetTitle>(GET_TITLE, { variables: { uri: firstUri } })
  const firstEpisodeUri = title?.episodes.at(0)?.uri
  const { loading: episodeLoading, data: { episode } = {} } = useQuery<GetEpisode>(GET_EPISODE, { variables: { uri: episodeUri ?? firstEpisodeUri, title }, skip: !firstEpisodeUri || !title })

  const [size, setSize] = useState<number>()
  const [stream, setStream] = useState<ReadableStream<Uint8Array>>()

  return (
    <div css={style}>
      <FKNMediaPlayer id={mediaId} size={size} stream={stream}/>
    </div>
  )
}
