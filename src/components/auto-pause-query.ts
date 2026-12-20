import { gql } from '../generated'

/** Only one inactive work at a time. A book's platforms list chapters but never open one. */
export const AUTO_PAUSE_MEDIA = gql(`
  subscription AutoPauseMedia($input: MediaInput!) {
    media(input: $input) {
      _id
      uri
      titles { title }
      settled
      type
      categories
      status
      episodeCount
      chapterCount
      streamingLinks { url }
      nextAiringEpisode { episodeNumber airingAt }
      episodes {
        _id
        episodeNumber
        unit
        unitNumber
        unitSequence
        releaseDate
        handles {
          relation
          node { _id uri origin releaseDate }
        }
      }
    }
  }
`)
