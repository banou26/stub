import { gql } from '../generated'

/**
 * Every tracker's whole list, joined one row per work: what the My list page and home's new episodes read. The
 * watched lists unless `medium` names BOOK, the reading lists, which only My list and home's Continue reading ask.
 */
export const VIEWER_LISTS = gql(`
  subscription ViewerLists($medium: Medium) {
    viewerLists(medium: $medium) {
      _id
      lists {
        _id
        state
        tracker { id name }
      }
      rows {
        _id
        uri
        episodeCount
        mediaStatus
        type
        countryOfOrigin
        volumeCount
        nextAiringEpisode { episodeNumber airingAt }
        disagreements
        summary { _id status progress progressVolumes score episodeCount updatedAt title cover }
        answers {
          _id
          state
          candidates
          episodeCount
          tracker { id name icon color canWrite canWriteProgress statuses scoreScale canClearScore }
          entry { _id status progress progressVolumes score episodeCount updatedAt }
        }
      }
    }
  }
`)
