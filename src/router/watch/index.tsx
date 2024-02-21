import { useLocation, useParams } from 'wouter'
import { css } from '@emotion/react'
import { useEffect, useMemo, useState } from 'react'
import { useQuery } from 'urql'
import { Uri, mergeScannarrUris, fromUriEpisodeId } from 'scannarr/src/utils/uri2'

import { fetch } from '../../utils/fetch'
import { Route, getRoutePath } from '../path'
import Spinner from '../../images/spinner.svg'

const style = css`
  display: grid;
  height: 100%;
  width: 100%;
  grid-template-rows: 100% auto;

  .source {
    padding: 0.5rem 1rem;
    margin: 0.5rem 0;
    border: none;
    border-radius: 0.5rem;
    font-size: 1.5rem;
    @media (min-width: 2560px) {
      font-size: 2.2rem;
    }
    background: rgb(35, 35, 35);
    cursor: pointer;
    z-index: 1;
  }

  .loading {
    position: absolute;
    top: 0;
    left: 0;
    height: 100%;
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-direction: column;
    font-size: 1.5rem;
    @media (min-width: 640px) {
      font-size: 2.2rem;
    }
    @media (min-width: 2560px) {
      font-size: 3rem;
    }
    gap: 1rem;

    .spinner {
      margin-top: -4rem;
    }
  }

  iframe {
    height: 100%;
    width: 100%;
    border: none;
  }

  .description {
    background: rgb(35, 35, 35);
    text-align: center;
    padding: 2.5rem;
    margin: 1.5rem auto;
    margin-bottom: 0;
    width: 150rem;
    white-space: pre-line;
  }
`


export const GET_PLAYBACK_SOURCES = `#graphql
  fragment PlaybackSourceFragment on PlaybackSource {
    origin
    id
    uri
    url
    type
    filename
    title {
      romanized
      english
      native
    }
    structure
    filesCount
    bytes
    uploadDate
    thumbnails
    team {
      origin
      id
      uri
      url
      name
    }
    resolution
    hash
    format
    episodeRange
    data
  }

  query GetPlaybackSources($uri: String, $origin: String, $id: String, $search: String, $name: String, $resolution: String, $season: Int, $number: Float) {
    playbackSourcePage(uri: $uri, origin: $origin, id: $id, search: $search, name: $name, resolution: $resolution, season: $season, number: $number) {
      nodes {
        handles {
          edges @stream {
            node {
              handles {
                edges {
                  node {
                    origin
                    id
                    uri
                    url
                  }
                }
              }
              ...PlaybackSourceFragment
            }
          }
        }
        ...PlaybackSourceFragment
      }
    }
  }
`


export const GET_WATCH_MEDIA = `#graphql
  fragment GetWatchMediaEpisodeFragment on Episode {
    origin
    id
    uri
    url

    airingAt
    number
    mediaUri
    timeUntilAiring
    thumbnail
    title {
      romanized
      english
      native
    }
    description
  }

  fragment GetWatchMediaFragment on Media {
    origin
    id
    uri
    url
    title {
      romanized
      english
      native
    }
    bannerImage
    coverImage {
      color
      default
      extraLarge
      large
      medium
      small
    }
    description
    shortDescription
    season
    seasonYear
    popularity
    averageScore
    episodeCount
    trailers {
      origin
      id
      uri
      url
      thumbnail
    }
    startDate {
      year
      month
      day
    }
    endDate {
      year
      month
      day
    }
    episodes {
      edges {
        node {
          ...GetWatchMediaEpisodeFragment
        }
      }
    }
  }

  query GetWatchMedia($uri: String!, $origin: String, $id: String) {
    media(uri: $uri, origin: $origin, id: $id) {
      handles {
        edges @stream {
          node {
            handles {
              edges {
                node {
                  origin
                  id
                  uri
                  url
                }
              }
            }
            ...GetWatchMediaFragment
          }
        }
      }
      ...GetWatchMediaFragment
    }
  }
`


const Watch = () => {
  const { mediaUri, episodeUri, sourceUri } = useParams() as { mediaUri: Uri, episodeUri: Uri, sourceUri?: Uri }
  const [location, setLocation] = useLocation()
  const setSearchParams =
    (init?: string | string[][] | Record<string, string> | URLSearchParams | undefined) =>
      setLocation(`${location}?${new URLSearchParams(init).toString()}`)
  const uri = mergeScannarrUris([mediaUri, episodeUri])
  const episodeId = fromUriEpisodeId(episodeUri).episodeId
  
  const [{ data: { Media: media } = { Media: undefined } }] = useQuery({
    query: GET_WATCH_MEDIA,
    variables: { input: { uri: mediaUri! } },
    pause: !mediaUri
  })

  const [{ error, data: { playbackSourcePage } = { playbackSourcePage: undefined } }] = useQuery(
    {
      query: GET_PLAYBACK_SOURCES,
      variables: { uri, number: Number(episodeId) },
      pause: !uri
    }
  )

  const currentSource = useMemo(
    () => playbackSourcePage?.nodes?.find((source) => source.uri === sourceUri),
    [playbackSourcePage?.nodes, sourceUri]
  )

  const currentSourceObject = useMemo(
    () => currentSource && JSON.parse(currentSource?.data),
    [currentSource]
  )
  
  useEffect(() => {
    if (!(currentSource && currentSource.uri !== sourceUri)) return
    setSearchParams({ details: currentSource.uri }, { replace: true })
  }, [currentSource, sourceUri])

  const onSourcesClick = () => {
    setSearchParams({ sources: 'formatted' })
  }
  
  useEffect(() => {
    if (!sortedSources) return
    for (const source of sortedSources) {
      if (!source.team?.url) continue
      getTeamIcon(source.team?.url, true)
    }
  }, [sortedSources])

  // const descriptionHtml = useMemo(
  //   () =>
  //     currentSource?.description
  //       ? DOMPurify.sanitize(marked.parse(currentSource?.description))
  //       : undefined,
  //   [currentSource?.description]
  // )


  return (
    <div css={style}>
      {
        currentSourceObject?.url
          ? (
            <div className='fullscreen'>
              <iframe
                src={currentSourceObject?.url}
                allow="fullscreen"
                allowFullScreen
              />
              <div>
                <button className='source' onClick={onSourcesClick}>Select sources manually</button>
              </div>
            </div>
          )
          : (
            <div>
                <div className='loading'>
                  <span>Loading...</span>
                  <span className='title'>
                    {
                      media?.title?.romanized
                      ?? media?.title?.english
                      ?? media?.title?.native
                    } - {episodeId}
                  </span>
                  <button className='source' onClick={onSourcesClick}>Select sources manually</button>
                  <img src={Spinner} alt="Loading" className='spinner'/>
                </div>
            </div>
          )
      }
      {/* <div
        className="description"
        dangerouslySetInnerHTML={{ __html: descriptionHtml }}
      ></div> */}
      <SourcesModal
        sources={sortedSources}
      />
    </div>
  )
}

export default Watch
